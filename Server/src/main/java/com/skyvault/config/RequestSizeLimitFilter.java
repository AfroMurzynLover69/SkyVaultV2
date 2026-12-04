package com.skyvault.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Rejects oversized JSON request bodies before Jackson reads them into memory.
 *
 * <p>Multipart uploads are deliberately not covered here: their size is a
 * separate storage/quota concern. The JSON endpoints only need small metadata
 * documents, so 256 KiB is a generous ceiling.</p>
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 6)
public class RequestSizeLimitFilter extends OncePerRequestFilter {

    static final long MAX_JSON_BYTES = 256L * 1024L;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        if (!path.startsWith("/api/")) {
            return true;
        }
        String contentType = request.getContentType();
        if (contentType == null) {
            return true;
        }
        String lower = contentType.toLowerCase(Locale.ROOT);
        return !(lower.startsWith("application/json") || lower.contains("+json"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain)
            throws ServletException, IOException {

        long declared = request.getContentLengthLong();
        if (declared > MAX_JSON_BYTES) {
            writeTooLarge(response);
            return;
        }

        LimitedRequest limited = new LimitedRequest(request);
        try {
            filterChain.doFilter(limited, response);
        } catch (RequestTooLargeException exception) {
            if (!response.isCommitted()) {
                writeTooLarge(response);
            }
            return;
        }

        if (limited.exceeded() && !response.isCommitted()) {
            writeTooLarge(response);
        }
    }

    private void writeTooLarge(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE);
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.getWriter().write(
                "{\"status\":413,\"error\":\"Payload Too Large\","
                        + "\"message\":\"The JSON request body is too large.\"}");
    }

    private static final class LimitedRequest extends HttpServletRequestWrapper {

        private final LimitedServletInputStream input;

        private LimitedRequest(HttpServletRequest request) throws IOException {
            super(request);
            this.input = new LimitedServletInputStream(request.getInputStream());
        }

        @Override
        public ServletInputStream getInputStream() {
            return input;
        }

        @Override
        public BufferedReader getReader() {
            String encoding = getCharacterEncoding();
            Charset charset = encoding == null
                    ? StandardCharsets.UTF_8
                    : Charset.forName(encoding);
            return new BufferedReader(new InputStreamReader(input, charset));
        }

        private boolean exceeded() {
            return input.exceeded;
        }
    }

    private static final class LimitedServletInputStream extends ServletInputStream {

        private final ServletInputStream delegate;
        private long count;
        private boolean exceeded;

        private LimitedServletInputStream(ServletInputStream delegate) {
            this.delegate = delegate;
        }

        @Override
        public int read() throws IOException {
            int value = delegate.read();
            if (value == -1) {
                return -1;
            }
            if (count >= MAX_JSON_BYTES) {
                exceeded = true;
                throw new RequestTooLargeException();
            }
            count++;
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (length == 0) {
                return 0;
            }
            int first = read();
            if (first == -1) {
                return -1;
            }
            buffer[offset] = (byte) first;
            int total = 1;
            while (total < length) {
                int next = read();
                if (next == -1) {
                    break;
                }
                buffer[offset + total] = (byte) next;
                total++;
            }
            return total;
        }

        @Override
        public boolean isFinished() {
            return exceeded || delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            delegate.setReadListener(readListener);
        }
    }

    private static final class RequestTooLargeException extends RuntimeException {
    }
}
