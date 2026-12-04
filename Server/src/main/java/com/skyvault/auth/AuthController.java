package com.skyvault.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import com.skyvault.error.ApiException;
import com.skyvault.logging.RequestLogFilter;
import com.skyvault.session.SessionService;
import com.skyvault.user.AppUser;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final SessionService sessionService;

    public AuthController(AuthService authService, SessionService sessionService) {
        this.authService = authService;
        this.sessionService = sessionService;
    }

    @PostMapping("/register")
    public ResponseEntity<SessionResponse> register(@Valid @RequestBody RegisterRequest request,
                                                    HttpServletRequest httpRequest,
                                                    HttpServletResponse response) {
        httpRequest.setAttribute(RequestLogFilter.USER_LABEL_ATTRIBUTE, request.email());
        AppUser user = authService.register(
                request.email(),
                request.authVerifier(),
                request.recoveryVerifier(),
                request.passwordSalt(),
                request.wrappedMasterKey(),
                request.wrappedMasterKeyIv());

        return withSession(user, response);
    }

    @PostMapping("/login")
    public ResponseEntity<SessionResponse> login(@Valid @RequestBody LoginRequest request,
                                                 HttpServletRequest httpRequest,
                                                 HttpServletResponse response) {
        httpRequest.setAttribute(RequestLogFilter.USER_LABEL_ATTRIBUTE, request.email());
        AppUser user = authService.authenticate(
                        request.email(),
                        request.authVerifier(),
                        request.recoveryVerifier())
                .orElseThrow(() -> ApiException.unauthorized("Invalid email or password"));
        return withSession(user, response);
    }

    @PostMapping("/recover")
    public ResponseEntity<SessionResponse> recover(@Valid @RequestBody RecoverRequest request,
                                                   HttpServletRequest httpRequest,
                                                   HttpServletResponse response) {
        httpRequest.setAttribute(RequestLogFilter.USER_LABEL_ATTRIBUTE, request.email());
        AppUser user = authService.recover(
                request.email(),
                request.recoveryVerifier(),
                request.authVerifier(),
                request.passwordSalt(),
                request.wrappedMasterKey(),
                request.wrappedMasterKeyIv());

        return withSession(user, response);
    }

    @PostMapping("/account/delete")
    public ResponseEntity<Void> deleteAccount(@Valid @RequestBody DeleteAccountRequest request,
                                              HttpServletRequest httpRequest,
                                              HttpServletResponse response) {
        Long userId = currentUserId(httpRequest);
        authService.deleteAccount(userId, request.currentAuthVerifier());

        ResponseCookie cleared = sessionService.destroySession(httpRequest);
        response.addHeader(HttpHeaders.SET_COOKIE, cleared.toString());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/password")
    public ResponseEntity<Void> changePassword(@Valid @RequestBody ChangePasswordRequest request,
                                               HttpServletRequest httpRequest,
                                               HttpServletResponse response) {
        Long userId = currentUserId(httpRequest);
        authService.changePassword(
                userId,
                request.currentAuthVerifier(),
                request.authVerifier(),
                request.passwordSalt(),
                request.wrappedMasterKey(),
                request.wrappedMasterKeyIv());

        ResponseCookie cookie = sessionService.createSession(userId);
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        ResponseCookie cleared = sessionService.destroySession(request);
        response.addHeader(HttpHeaders.SET_COOKIE, cleared.toString());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/crypto")
    public CryptoResponse crypto(@RequestParam("email") String email) {
        AuthService.CryptoMaterial material = authService.cryptoMaterial(email);
        return new CryptoResponse(
                material.passwordSalt(),
                material.wrappedMasterKey(),
                material.wrappedMasterKeyIv());
    }

    @GetMapping("/me")
    public ProfileResponse me(HttpServletRequest request) {
        Long userId = currentUserId(request);
        AppUser user = authService.profile(userId)
                .orElseThrow(() -> ApiException.unauthorized("Session expired"));
        return new ProfileResponse(
                user.getId(),
                user.getEmail(),
                user.getQuotaBytes(),
                user.getUsedBytes(),
                user.getCreatedAt(),
                user.getPlan(),
                authService.isPlanActive(user),
                user.getPlanStartedAt(),
                user.getPlanExpiresAt(),
                user.getEncryptedSettings(),
                user.getSettingsIv());
    }

    @PostMapping("/settings")
    public ResponseEntity<Void> updateSettings(@Valid @RequestBody SettingsRequest request,
                                               HttpServletRequest httpRequest) {
        authService.updateSettings(
                currentUserId(httpRequest),
                request.encryptedSettings(),
                request.settingsIv());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/plan")
    public ResponseEntity<Void> updatePlan(@Valid @RequestBody PlanRequest request,
                                           HttpServletRequest httpRequest) {
        authService.updatePlan(currentUserId(httpRequest), request.plan());
        return ResponseEntity.noContent().build();
    }

    private ResponseEntity<SessionResponse> withSession(AppUser user, HttpServletResponse response) {
        ResponseCookie cookie = sessionService.createSession(user.getId());
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return ResponseEntity.ok(new SessionResponse(user.getId(), user.getEmail()));
    }

    private Long currentUserId(HttpServletRequest request) {
        Object userId = request.getAttribute(SessionService.REQUEST_ATTRIBUTE);
        if (userId instanceof Long value) {
            return value;
        }
        throw ApiException.unauthorized("Login required");
    }

    public record RegisterRequest(
            @NotBlank @Size(max = 254) String email,
            @NotBlank @Size(max = 64) String authVerifier,
            @NotBlank @Size(max = 64) String recoveryVerifier,
            @NotBlank @Size(max = 64) String passwordSalt,
            @NotBlank @Size(max = 128) String wrappedMasterKey,
            @NotBlank @Size(max = 64) String wrappedMasterKeyIv) {
    }

    public record LoginRequest(
            @NotBlank @Size(max = 254) String email,
            @NotBlank @Size(max = 64) String authVerifier,
            @Size(max = 64) String recoveryVerifier) {
    }

    public record RecoverRequest(
            @NotBlank @Size(max = 254) String email,
            @NotBlank @Size(max = 64) String recoveryVerifier,
            @NotBlank @Size(max = 64) String authVerifier,
            @NotBlank @Size(max = 64) String passwordSalt,
            @NotBlank @Size(max = 128) String wrappedMasterKey,
            @NotBlank @Size(max = 64) String wrappedMasterKeyIv) {
    }

    public record DeleteAccountRequest(
            @NotBlank @Size(max = 64) String currentAuthVerifier) {
    }

    public record ChangePasswordRequest(
            @NotBlank @Size(max = 64) String currentAuthVerifier,
            @NotBlank @Size(max = 64) String authVerifier,
            @NotBlank @Size(max = 64) String passwordSalt,
            @NotBlank @Size(max = 128) String wrappedMasterKey,
            @NotBlank @Size(max = 64) String wrappedMasterKeyIv) {
    }

    public record SettingsRequest(
            @NotBlank @Size(max = 8192) String encryptedSettings,
            @NotBlank @Size(max = 64) String settingsIv) {
    }

    public record PlanRequest(@NotBlank @Size(max = 16) String plan) {
    }

    public record SessionResponse(Long userId, String email) {
    }

    public record CryptoResponse(String passwordSalt,
                                 String wrappedMasterKey,
                                 String wrappedMasterKeyIv) {
    }

    public record ProfileResponse(Long userId,
                                  String email,
                                  long quotaBytes,
                                  long usedBytes,
                                  java.time.OffsetDateTime createdAt,
                                  String plan,
                                  boolean planActive,
                                  java.time.OffsetDateTime planStartedAt,
                                  java.time.OffsetDateTime planExpiresAt,
                                  String encryptedSettings,
                                  String settingsIv) {
    }
}
