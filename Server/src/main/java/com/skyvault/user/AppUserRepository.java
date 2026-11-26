package com.skyvault.user;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface AppUserRepository extends JpaRepository<AppUser, Long> {

    Optional<AppUser> findByEmail(String email);

    boolean existsByEmail(String email);

    /**
     * Reserves quota in one conditional UPDATE, so concurrent uploads cannot
     * both pass the check against the same stale used_bytes value.
     */
    @Modifying(flushAutomatically = true)
    @Query("""
            update AppUser u
               set u.usedBytes = u.usedBytes + :bytes
             where u.id = :userId
               and u.usedBytes <= u.quotaBytes - :bytes
            """)
    int reserveQuota(@Param("userId") Long userId, @Param("bytes") long bytes);

    @Modifying(flushAutomatically = true)
    @Query("""
            update AppUser u
               set u.usedBytes = case
                   when u.usedBytes >= :bytes then u.usedBytes - :bytes
                   else 0
               end
             where u.id = :userId
            """)
    int releaseQuota(@Param("userId") Long userId, @Param("bytes") long bytes);
}
