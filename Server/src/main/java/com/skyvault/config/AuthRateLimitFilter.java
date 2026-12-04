package com.skyvault.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Small in-memory sliding-window limiter for the publicly reachable auth
 * endpoints. This is not a replacement for a reverse-proxy/WAF limiter, but it
 * stops trivial login/registration floods on a single-node deployment.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 7)
public class AuthRateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;
    private static final int RETRY_AFTER_SECONDS = 60;

    private static final Map<String, Integer> LIMITS = Map.of(
            "/api/auth/login", 20,
            "/api/auth/register", 10,
            "/api/auth/recover", 10,
            "/api/auth/password", 10,
            "/api/auth/account/delete", 5,
            "/api/auth/crypto", 60
    );

    private final ConcurrentHashMap<String, Deque<Long>> windows = new ConcurrentHashMap<>();

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !LIMITS.containsKey(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain)
            throws ServletException, IOException {

        String path = request.getRequestURI();
        int limit = LIMITS.get(path);
        String remote = remoteAddress(request);
        // Keep the developer/test experience on loopback pleasant while remote
        // clients still get the strict production limits.
        int effectiveLimit = LocalOnlyInterceptor.isLoopback(remote) ? limit * 10 : limit;
        String key = remote + "|" + path;

        if (!allow(key, effectiveLimit)) {
            response.setStatus(429);
            response.setContentType("application/json;charset=UTF-8");
            response.setHeader("Retry-After", String.valueOf(RETRY_AFTER_SECONDS));
            response.setHeader("Cache-Control", "no-store");
            response.getWriter().write(
                    "{\"status\":429,\"error\":\"Too Many Requests\","
                            + "\"message\":\"Too many authentication attempts. Try again in a minute.\"}");
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean allow(String key, int limit) {
        long now = System.currentTimeMillis();
        Deque<Long> hits = windows.computeIfAbsent(key, ignored -> new ArrayDeque<>());
        synchronized (hits) {
            while (!hits.isEmpty() && hits.peekFirst() <= now - WINDOW_MS) {
                hits.pollFirst();
            }
            if (hits.size() >= limit) {
                return false;
            }
            hits.addLast(now);
            return true;
        }
    }

    @Scheduled(fixedDelay = 300_000L, initialDelay = 300_000L)
    public void cleanup() {
        long cutoff = System.currentTimeMillis() - WINDOW_MS;
        windows.entrySet().removeIf(entry -> {
            Deque<Long> hits = entry.getValue();
            synchronized (hits) {
                return hits.isEmpty() || hits.peekLast() <= cutoff;
            }
        });
    }

    private static String remoteAddress(HttpServletRequest request) {
        String address = request.getRemoteAddr();
        return address == null || address.isBlank() ? "unknown" : address;
    }
}
