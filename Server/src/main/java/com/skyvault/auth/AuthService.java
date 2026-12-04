package com.skyvault.auth;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.skyvault.config.StorageProperties;
import com.skyvault.error.ApiException;
import com.skyvault.file.StorageService;
import com.skyvault.plan.PlanStateFile;
import com.skyvault.session.UserSessionRepository;
import com.skyvault.user.AppUser;
import com.skyvault.user.AppUserRepository;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

@Service
public class AuthService {

    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[^\\s@/\\\\]+@[^\\s@/\\\\]+\\.[^\\s@/\\\\]+$");

    private static final int SETTINGS_IV_BYTES = 12;
    private static final int MAX_SETTINGS_BYTES = 4096;

    private static final long GIB = 1024L * 1024L * 1024L;
    public static final int PLAN_DURATION_DAYS = 30;
    private static final Map<String, Long> PLAN_QUOTAS = Map.of(
            "free", 5 * GIB,
            "plus", 200 * GIB,
            "pro", 1024 * GIB);

    private final AppUserRepository userRepository;
    private final UserSessionRepository sessionRepository;
    private final PlanStateFile planStateFile;
    private final StorageService storageService;

    private final long defaultQuotaBytes;
    private final SecureRandom random = new SecureRandom();
    private final byte[] fakeSaltSecret = new byte[32];
    private final String dummyVerifierHash;

    public AuthService(AppUserRepository userRepository,
                       UserSessionRepository sessionRepository,
                       PlanStateFile planStateFile,
                       StorageService storageService,
                       StorageProperties storageProperties) {
        this.userRepository = userRepository;
        this.sessionRepository = sessionRepository;
        this.planStateFile = planStateFile;
        this.storageService = storageService;
        this.defaultQuotaBytes = storageProperties.defaultQuotaGb() * GIB;

        random.nextBytes(fakeSaltSecret);
        this.dummyVerifierHash = Base64.getEncoder()
                .encodeToString(sha256("skyvault-dummy-verifier".getBytes(StandardCharsets.UTF_8)));
    }

    @Transactional
    public AppUser register(String rawEmail,
                            String authVerifier,
                            String recoveryVerifier,
                            String passwordSalt,
                            String wrappedMasterKey,
                            String wrappedMasterKeyIv) {
        String email = normalizeEmail(rawEmail);

        if (!isValidEmail(email)) {
            throw ApiException.badRequest("Invalid email address");
        }
        if (!CryptoPackage.isValid(authVerifier, passwordSalt, wrappedMasterKey, wrappedMasterKeyIv)
                || !CryptoPackage.isValidRecoveryVerifier(recoveryVerifier)) {
            throw ApiException.badRequest("Invalid crypto package");
        }
        if (userRepository.existsByEmail(email)) {
            throw ApiException.conflict("An account with this email already exists");
        }

        AppUser user = new AppUser(
                email,
                CryptoPackage.hashVerifier(authVerifier),
                CryptoPackage.hashVerifier(recoveryVerifier),
                passwordSalt,
                wrappedMasterKey,
                wrappedMasterKeyIv,
                defaultQuotaBytes);

        AppUser saved = userRepository.save(user);
        planStateFile.refreshIfNeeded();
        return saved;
    }

    @Transactional
    public Optional<AppUser> authenticate(String rawEmail,
                                          String authVerifier,
                                          String recoveryVerifier) {
        String email = normalizeEmail(rawEmail);

        if (authVerifier == null || authVerifier.isBlank()) {
            return Optional.empty();
        }

        Optional<AppUser> user = userRepository.findByEmail(email);

        String storedHash = user.map(AppUser::getAuthVerifierHash).orElse(dummyVerifierHash);
        boolean matches = CryptoPackage.verifierMatches(authVerifier, storedHash);

        if (!matches || user.isEmpty()) {
            return Optional.empty();
        }

        AppUser account = user.get();
        // Accounts created before recovery support learn their recovery
        // verifier on the first password login. A stolen session cannot do
        // this because it never sees the password-derived auth verifier.
        if (!account.hasRecoveryVerifier()
                && CryptoPackage.isValidRecoveryVerifier(recoveryVerifier)) {
            account.setRecoveryVerifierHash(CryptoPackage.hashVerifier(recoveryVerifier));
            userRepository.save(account);
        }
        return Optional.of(account);
    }

    @Transactional
    public AppUser recover(String rawEmail,
                           String recoveryVerifier,
                           String authVerifier,
                           String passwordSalt,
                           String wrappedMasterKey,
                           String wrappedMasterKeyIv) {
        String email = normalizeEmail(rawEmail);

        if (!isValidEmail(email)
                || !CryptoPackage.isValidRecoveryVerifier(recoveryVerifier)
                || !CryptoPackage.isValid(authVerifier, passwordSalt, wrappedMasterKey, wrappedMasterKeyIv)) {
            throw ApiException.badRequest("Invalid recovery request");
        }

        Optional<AppUser> user = userRepository.findByEmail(email);
        String storedHash = user.map(AppUser::getRecoveryVerifierHash)
                .filter(hash -> hash != null && !hash.isBlank())
                .orElse(dummyVerifierHash);
        boolean matches = CryptoPackage.verifierMatches(recoveryVerifier, storedHash);

        if (!matches || user.isEmpty()) {
            throw ApiException.unauthorized("Invalid email or recovery key");
        }

        AppUser account = user.get();
        account.replaceCryptoMaterial(
                CryptoPackage.hashVerifier(authVerifier),
                passwordSalt,
                wrappedMasterKey,
                wrappedMasterKeyIv);
        // Revoke every old session in the same transaction as the credential
        // change. A new session is created by the controller after this commit.
        sessionRepository.deleteByUserId(account.getId());
        return userRepository.save(account);
    }

    @Transactional
    public AppUser changePassword(Long userId,
                                  String currentAuthVerifier,
                                  String authVerifier,
                                  String passwordSalt,
                                  String wrappedMasterKey,
                                  String wrappedMasterKeyIv) {
        AppUser user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("Session expired"));

        if (currentAuthVerifier == null
                || currentAuthVerifier.isBlank()
                || !CryptoPackage.verifierMatches(currentAuthVerifier, user.getAuthVerifierHash())) {
            throw ApiException.badRequest("Current password is incorrect");
        }
        if (!CryptoPackage.isValid(authVerifier, passwordSalt, wrappedMasterKey, wrappedMasterKeyIv)) {
            throw ApiException.badRequest("Invalid crypto package");
        }

        user.replaceCryptoMaterial(
                CryptoPackage.hashVerifier(authVerifier),
                passwordSalt,
                wrappedMasterKey,
                wrappedMasterKeyIv);
        // Revoke every old session in the same transaction as the credential
        // change. A new session is created by the controller after this commit.
        sessionRepository.deleteByUserId(userId);

        return userRepository.save(user);
    }

    @Transactional
    public void deleteAccount(Long userId, String currentAuthVerifier) {
        AppUser user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("Session expired"));

        if (currentAuthVerifier == null
                || currentAuthVerifier.isBlank()
                || !CryptoPackage.verifierMatches(currentAuthVerifier, user.getAuthVerifierHash())) {
            throw ApiException.badRequest("Current password is incorrect");
        }

        // Files first: if the disk cannot be cleaned, keep the account so the
        // user can retry instead of leaving unreachable blobs behind.
        storageService.deleteUserData(userId);
        userRepository.delete(user);
        userRepository.flush();
        planStateFile.refreshIfNeeded();
    }

    @Transactional(readOnly = true)
    public Optional<AppUser> profile(Long userId) {
        return userRepository.findById(userId);
    }

    @Transactional
    public AppUser updateSettings(Long userId, String encryptedSettings, String settingsIv) {
        if (encryptedSettings == null || settingsIv == null) {
            throw ApiException.badRequest("Invalid settings payload");
        }

        byte[] ciphertext;
        byte[] iv;
        try {
            ciphertext = Base64.getDecoder().decode(encryptedSettings);
            iv = Base64.getDecoder().decode(settingsIv);
        } catch (IllegalArgumentException exception) {
            throw ApiException.badRequest("Invalid settings payload");
        }

        if (ciphertext.length == 0
                || ciphertext.length > MAX_SETTINGS_BYTES
                || iv.length != SETTINGS_IV_BYTES) {
            throw ApiException.badRequest("Invalid settings payload");
        }

        AppUser user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("Session expired"));
        user.setEncryptedSettings(encryptedSettings);
        user.setSettingsIv(settingsIv);
        return userRepository.save(user);
    }

    @Transactional
    public AppUser updatePlan(Long userId, String plan) {
        Long quota = plan == null ? null : PLAN_QUOTAS.get(plan);
        if (quota == null) {
            throw ApiException.badRequest("Unknown plan");
        }

        AppUser user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("Session expired"));
        if (user.getUsedBytes() > quota) {
            throw ApiException.conflict("The selected plan is smaller than the data already stored");
        }

        OffsetDateTime now = OffsetDateTime.now();
        user.changePlan(plan, quota, now, now.plusDays(PLAN_DURATION_DAYS));
        AppUser saved = userRepository.save(user);
        planStateFile.refreshIfNeeded();
        return saved;
    }

    @Transactional(readOnly = true)
    public boolean isPlanActive(AppUser user) {
        return user.isPlanActive(OffsetDateTime.now());
    }

    @Transactional(readOnly = true)
    public CryptoMaterial cryptoMaterial(String rawEmail) {
        String email = normalizeEmail(rawEmail);

        return userRepository.findByEmail(email)
                .map(user -> new CryptoMaterial(
                        user.getPasswordSalt(),
                        user.getWrappedMasterKey(),
                        user.getWrappedMasterKeyIv()))
                .orElseGet(() -> fakeMaterialFor(email));
    }

    private CryptoMaterial fakeMaterialFor(String email) {
        byte[] digest = hmacSha256(fakeSaltSecret, ("salt:" + email).getBytes(StandardCharsets.UTF_8));
        byte[] fakeIv = hmacSha256(fakeSaltSecret, ("iv:" + email).getBytes(StandardCharsets.UTF_8));
        byte[] fakeWrapped = hmacSha256(fakeSaltSecret, ("key:" + email).getBytes(StandardCharsets.UTF_8));

        Base64.Encoder encoder = Base64.getEncoder();
        return new CryptoMaterial(
                encoder.encodeToString(slice(digest, CryptoPackage.PASSWORD_SALT_BYTES)),
                encoder.encodeToString(concat(fakeWrapped, slice(fakeIv, 16))),
                encoder.encodeToString(slice(fakeIv, CryptoPackage.IV_BYTES)));
    }

    public static String normalizeEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    public static boolean isValidEmail(String email) {
        return email != null
                && email.length() >= 3
                && email.length() <= 254
                && EMAIL_PATTERN.matcher(email).matches();
    }

    private static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (Exception exception) {
            throw new IllegalStateException("SHA-256 algorithm not available", exception);
        }
    }

    private static byte[] hmacSha256(byte[] key, byte[] data) {
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (Exception exception) {
            throw new IllegalStateException("HmacSHA256 algorithm not available", exception);
        }
    }

    private static byte[] slice(byte[] source, int length) {
        byte[] result = new byte[Math.min(length, source.length)];
        System.arraycopy(source, 0, result, 0, result.length);
        return result;
    }

    private static byte[] concat(byte[] first, byte[] second) {
        byte[] result = new byte[first.length + second.length];
        System.arraycopy(first, 0, result, 0, first.length);
        System.arraycopy(second, 0, result, first.length, second.length);
        return result;
    }

    public record CryptoMaterial(String passwordSalt, String wrappedMasterKey, String wrappedMasterKeyIv) {
    }
}
