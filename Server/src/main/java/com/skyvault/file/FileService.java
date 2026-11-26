package com.skyvault.file;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import com.skyvault.error.ApiException;
import com.skyvault.user.AppUserRepository;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

@Service
public class FileService {

    private static final Pattern PATH_HASH_PATTERN = Pattern.compile("^[a-f0-9]{64}$");

    private final StoredFileRepository fileRepository;
    private final AppUserRepository userRepository;
    private final StorageService storageService;

    public FileService(StoredFileRepository fileRepository,
                       AppUserRepository userRepository,
                       StorageService storageService) {
        this.fileRepository = fileRepository;
        this.userRepository = userRepository;
        this.storageService = storageService;
    }

    @Transactional
    public StoredFile createFile(Long userId,
                                 String pathHash,
                                 String encryptedVirtualPath,
                                 String virtualPathIv,
                                 long sizeBytes,
                                 MultipartFile blob) {
        validateMetadata(pathHash, encryptedVirtualPath, virtualPathIv);

        if (blob == null || blob.isEmpty()) {
            throw ApiException.badRequest("Missing file content");
        }
        if (fileRepository.existsByUserIdAndPathHashAndInTrashFalse(userId, pathHash)) {
            throw ApiException.conflict("A file at this path already exists");
        }

        // The client supplies sizeBytes as display metadata. Quota is charged
        // for the bytes that actually arrived in the multipart body.
        long uploadedBytes = blob.getSize();
        if (uploadedBytes <= 0) {
            throw ApiException.badRequest("Missing file content");
        }
        long plaintextSize = Math.max(0, sizeBytes);
        reserveQuota(userId, uploadedBytes);

        StorageService.StoredBlob stored;
        try {
            stored = storageService.store(userId, blob.getInputStream());
        } catch (IOException exception) {
            // The quota reservation is rolled back together with the transaction.
            throw new ApiException(org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR,
                    "Failed to save the file");
        }

        try {
            StoredFile file = new StoredFile(
                    userId,
                    pathHash,
                    encryptedVirtualPath,
                    virtualPathIv,
                    stored.blobId(),
                    plaintextSize,
                    stored.sizeBytes(),
                    false);
            return fileRepository.save(file);
        } catch (RuntimeException exception) {
            // The quota reservation is rolled back together with the transaction.
            storageService.delete(userId, stored.blobId());
            throw exception;
        }
    }

    @Transactional
    public StoredFile createFolder(Long userId,
                                   String pathHash,
                                   String encryptedVirtualPath,
                                   String virtualPathIv) {
        validateMetadata(pathHash, encryptedVirtualPath, virtualPathIv);

        if (fileRepository.existsByUserIdAndPathHashAndInTrashFalse(userId, pathHash)) {
            throw ApiException.conflict("An item at this path already exists");
        }

        StoredFile folder = new StoredFile(
                userId, pathHash, encryptedVirtualPath, virtualPathIv, null, 0, 0, true);
        return fileRepository.save(folder);
    }

    @Transactional(readOnly = true)
    public List<StoredFile> listActive(Long userId) {
        return fileRepository.findByUserIdAndInTrashFalseOrderByModifiedAtDesc(userId);
    }

    @Transactional(readOnly = true)
    public List<StoredFile> listTrash(Long userId) {
        return fileRepository.findByUserIdAndInTrashTrueOrderByTrashedAtDesc(userId);
    }

    @Transactional(readOnly = true)
    public StoredFile require(Long userId, String pathHash) {
        validatePathHash(pathHash);
        return fileRepository.findByUserIdAndPathHashAndInTrashFalse(userId, pathHash)
                .orElseThrow(() -> ApiException.notFound("File not found"));
    }

    @Transactional(readOnly = true)
    public Path contentPath(Long userId, String pathHash) {
        StoredFile file = require(userId, pathHash);
        if (file.isFolder() || file.getBlobId() == null) {
            throw ApiException.badRequest("This is not a file");
        }

        try {
            Path path = storageService.locate(userId, file.getBlobId());
            if (!Files.exists(path)) {
                throw ApiException.notFound("File content does not exist");
            }
            return path;
        } catch (IllegalArgumentException exception) {
            throw ApiException.notFound("File content does not exist");
        }
    }

    @Transactional
    public StoredFile move(Long userId,
                           String pathHash,
                           String newPathHash,
                           String newEncryptedPath,
                           String newIv) {
        StoredFile file = require(userId, pathHash);
        validateMetadata(newPathHash, newEncryptedPath, newIv);

        if (!pathHash.equals(newPathHash)
                && fileRepository.existsByUserIdAndPathHashAndInTrashFalse(userId, newPathHash)) {
            throw ApiException.conflict("An item at this path already exists");
        }

        file.renameTo(newPathHash, newEncryptedPath, newIv);
        return file;
    }

    @Transactional
    public StoredFile moveToTrash(Long userId, String pathHash) {
        StoredFile file = require(userId, pathHash);
        file.moveToTrash();
        return file;
    }

    @Transactional
    public StoredFile restore(Long userId, String pathHash) {
        StoredFile file = fileRepository.findByUserIdAndPathHashAndInTrashFalse(userId, pathHash)
                .orElseGet(() -> fileRepository.findByUserIdAndInTrashTrueOrderByTrashedAtDesc(userId)
                        .stream()
                        .filter(candidate -> pathHash.equals(candidate.getPathHash()))
                        .findFirst()
                        .orElseThrow(() -> ApiException.notFound("Item not found in trash")));

        if (!file.isInTrash()) {
            return file;
        }
        if (fileRepository.existsByUserIdAndPathHashAndInTrashFalse(userId, pathHash)) {
            throw ApiException.conflict("Another item already exists at this path");
        }

        file.restoreFromTrash();
        return file;
    }

    @Transactional
    public StoredFile toggleStar(Long userId, String pathHash) {
        StoredFile file = require(userId, pathHash);
        file.toggleStarred();
        return file;
    }

    @Transactional
    public void deletePermanently(Long userId, String pathHash) {
        validatePathHash(pathHash);

        StoredFile file = fileRepository.findByUserIdAndPathHashAndInTrashFalse(userId, pathHash)
                .or(() -> fileRepository.findByUserIdAndInTrashTrueOrderByTrashedAtDesc(userId)
                        .stream()
                        .filter(candidate -> pathHash.equals(candidate.getPathHash()))
                        .findFirst())
                .orElseThrow(() -> ApiException.notFound("File not found"));

        if (!file.isInTrash()) {
            throw ApiException.conflict("Move the item to the trash first");
        }

        if (file.getBlobId() != null) {
            storageService.delete(userId, file.getBlobId());
        }
        fileRepository.delete(file);
        releaseQuota(userId, file.getStoredSizeBytes());
    }

    private void validateMetadata(String pathHash, String encryptedVirtualPath, String virtualPathIv) {
        validatePathHash(pathHash);
        if (encryptedVirtualPath == null || encryptedVirtualPath.isBlank()
                || encryptedVirtualPath.length() > 4096) {
            throw ApiException.badRequest("Missing encrypted path");
        }
        if (virtualPathIv == null || virtualPathIv.isBlank() || virtualPathIv.length() > 64) {
            throw ApiException.badRequest("Missing path initialization vector");
        }
    }

    private void validatePathHash(String pathHash) {
        if (pathHash == null || !PATH_HASH_PATTERN.matcher(pathHash).matches()) {
            throw ApiException.badRequest("Invalid path hash");
        }
    }

    private void reserveQuota(Long userId, long bytes) {
        if (bytes <= 0) {
            return;
        }
        if (userRepository.reserveQuota(userId, bytes) == 0) {
            if (!userRepository.existsById(userId)) {
                throw ApiException.unauthorized("Session expired");
            }
            throw ApiException.payloadTooLarge("Account storage limit exceeded");
        }
    }

    private void releaseQuota(Long userId, long bytes) {
        if (bytes > 0) {
            userRepository.releaseQuota(userId, bytes);
        }
    }
}
