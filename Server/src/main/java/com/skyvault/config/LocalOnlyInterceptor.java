package com.skyvault.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.io.IOException;
import java.net.InetAddress;

/**
 * Diagnostics and the synthetic delay endpoint are operator tools. They are
 * limited to loopback so an authenticated LAN user cannot inspect the server
 * configuration or hold request slots with {@code /api/ping}.
 */
@Component
public class LocalOnlyInterceptor implements HandlerInterceptor {

    @Override
    public boolean preHandle(HttpServletRequest request,
                             HttpServletResponse response,
                             Object handler) throws IOException {
        if (isLoopback(request.getRemoteAddr())) {
            return true;
        }

        response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.getWriter().write(
                "{\"status\":403,\"error\":\"Forbidden\","
                        + "\"message\":\"This diagnostic endpoint is available only from the server machine.\"}");
        return false;
    }

    static boolean isLoopback(String remoteAddress) {
        if (remoteAddress == null || remoteAddress.isBlank()) {
            return false;
        }
        String value = remoteAddress.trim().toLowerCase();
        if (value.equals("localhost")
                || value.equals("127.0.0.1")
                || value.equals("::1")
                || value.equals("0:0:0:0:0:0:0:1")
                || value.startsWith("127.")
                || value.startsWith("::ffff:127.")) {
            return true;
        }
        try {
            return InetAddress.getByName(value).isLoopbackAddress();
        } catch (Exception exception) {
            return false;
        }
    }
}
