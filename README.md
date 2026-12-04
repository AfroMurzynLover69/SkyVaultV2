<p align="center">
  <img src="assets/hero.svg" alt="SkyVault — Zero-Knowledge encrypted cloud storage" width="100%">
</p>

<div align="center">

# SkyVault

**Self-hosted, Zero-Knowledge cloud storage. The server stores only ciphertext — it never sees your files, file names or master key.**

[![Java 25](https://img.shields.io/badge/Java-25-ED8B00?logo=openjdk&logoColor=white)](https://openjdk.org/)
[![Spring Boot 4.1](https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F?logo=springboot&logoColor=white)](https://spring.io/projects/spring-boot)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![AES-GCM 256](https://img.shields.io/badge/AES--GCM-256-b8ff5c)](#security-model)
[![Zero-Knowledge](https://img.shields.io/badge/Zero--Knowledge-yes-8ef0c0)](#security-model)

[Overview](#overview) · [Screenshots](#screenshots) · [Highlights](#highlights) · [Security model](#security-model) · [Quick start](#quick-start) · [Documentation](#documentation)

</div>

---

## Overview

SkyVault is a **self-hosted cloud drive** where encryption happens **in the browser**, before anything is sent to the server. The password is stretched with **Argon2id (256 MB)** into a verifier and a key-encryption key; the random **master key** is wrapped with it and kept in the tab's memory. Files, file names, folder paths and user settings are encrypted with **AES-GCM 256** using keys derived through **HKDF-SHA256**.

The **Spring Boot server** authenticates sessions, stores ciphertext, enforces quotas and plans, and writes backups — but it never receives the password, the master key or any plaintext. A full database and disk dump does not reveal a single file.

> **Engineering thesis** — *Implementation of the Zero-Knowledge architecture in an application that allows storing encrypted data in a computing cloud.*
> Patryk Rysiński · Kielce University of Technology · Teleinformatics

The project is complete and working: **registration and login, drive and libraries, encrypted media galleries, trash, search, plans with expiry, recovery card, four themes, HTTPS, rate limits, server-side backups, tests and a load test**.

## Screenshots

| | |
|:---:|:---:|
| <img src="docs/screenshots/01-login.png" width="100%" alt="SkyVault sign-in screen"> | <img src="docs/screenshots/02-drive.png" width="100%" alt="My Drive with folders and files"> |
| **Sign in** — *Your files. Your key.* The password never leaves the tab. | **My Drive** — folders, files and libraries; all metadata is encrypted. |
| <img src="docs/screenshots/03-images.png" width="100%" alt="Encrypted image gallery"> | <img src="docs/screenshots/04-storage.png" width="100%" alt="Storage view"> |
| **Images** — gallery with thumbnails generated locally from decrypted blobs. | **Storage** — quota, largest files and real encryption overhead. |
| <img src="docs/screenshots/05-plans.png" width="100%" alt="Storage plans"> | <img src="docs/screenshots/06-themes.png" width="100%" alt="Color themes"> |
| **Plans** — three 30-day plans, enforced by the server. | **Themes** — Mono, Nord, Forest and Amber; encrypted per account. |

## Highlights

- **Zero-Knowledge by design** — Argon2id 256 MB → HKDF-SHA256 → AES-GCM 256; the master key lives only in the tab and is stored on the server solely as a wrapped blob.
- **Encrypted metadata** — file names, folder paths, the chosen theme and user settings are ciphertext too; the database only sees hashes and encrypted strings.
- **Streaming upload with progress** — files are encrypted in the tab, sent as blobs, and the quota is reserved atomically against the bytes actually received. No plaintext touches the server's disk.
- **Media without ffmpeg** — photo thumbnails are rasterised with Canvas, videos get a poster frame, audio uses embedded cover art or a generated waveform; decryption and rendering happen only in the browser.
- **A real drive** — folders, drag & drop, search, starred, recent, trash with restore, context menu, keyboard shortcuts and a grid/list switch remembered per library.
- **Plans and recovery** — 30-day plans with server-side expiry; a recovery card restores access, and changing the master password re-wraps only the key — files are never re-encrypted.
- **Hardened server** — TLS, CSP and security headers, login rate limiting, request-size limits, a 256-slot concurrency limit and `Cache-Control: no-store` for the SPA.
- **Operations included** — Flyway migrations, PostgreSQL, verified LZMA2 backups, JUnit tests, an API test script and a load test.

## Security model

<p align="center">
  <img src="assets/zero-knowledge.svg" alt="The Zero-Knowledge boundary: browser holds the key, server holds ciphertext" width="100%">
</p>

1. **Browser (trusted).** The password is stretched with Argon2id into a verifier (sent to the server) and a KEK (never sent). The KEK unwraps the master key, which exists only in JavaScript memory. AES-GCM encrypts files, names and settings; HKDF derives separate subkeys for each purpose.
2. **Transport.** Everything travels over HTTPS. The server receives a verifier, a wrapped master key, ciphertext blobs and hashes — nothing it can decrypt.
3. **Server (untrusted).** Spring Boot enforces sessions, quotas, plans and rate limits. PostgreSQL stores users, sessions and encrypted file metadata; the disk stores encrypted blobs. Backups contain the same ciphertext.

The full threat model, API contract and hardening details are in [Security hardening](#security-hardening) and [Zero-Knowledge API](#zero-knowledge-api).

## Quick start

**Requirements:** JDK 25, PostgreSQL 18, `JAVA_HOME` set. Maven is not needed — the `mvnw` wrapper downloads it.

```powershell
git clone https://github.com/AfroMurzynLover69/SkyVaultV2.git
cd SkyVaultV2

# PostgreSQL (defaults from skyvault.config.json)
psql -U postgres -c "CREATE ROLE skyvault LOGIN PASSWORD 'skyvault';"
psql -U postgres -c "CREATE DATABASE skyvault OWNER skyvault;"

# Build and run (creates the schema with Flyway)
.\SkyVault.cmd
```

Open **https://localhost:8443**, accept the self-signed development certificate, create an account and **download the recovery card**. The default configuration listens on `0.0.0.0:8443` with HTTPS; machine-local overrides go in `skyvault.config.local.json` (gitignored).

## Documentation

| Section | Contents |
|---|---|
| [Structure](#structure) | modules, folders, why Web and Server are separate |
| [Architecture](#architecture) | component and runtime diagrams |
| [Running](#running) | launcher modes, build, tests |
| [Server configuration](#server-configuration) | JVM, threads, database, sessions, backups |
| [Security hardening](#security-hardening) | headers, CSP, limits, local-only endpoints |
| [Zero-Knowledge API](#zero-knowledge-api) | blob format, authentication, recovery, files |
| [Interface (GUI)](#interface-gui) | views, upload, galleries, plans, shortcuts |
| [Concurrency limit](#concurrency-limit) | the 256-slot semaphore |
| [Database](#database) | schema, storage layout, migrations |
| [Server-side backups](#server-side-backups) | LZMA2 archives, verification, retention |
| [Tests](#tests) | unit, API and concurrency tests |
| [Next steps](#next-steps) | roadmap |

---

## Structure

```
SkyVault\
|-- SkyVault.ps1      <- LAUNCHER. Reads the config and starts the modules.
|-- SkyVault.cmd      <- same as above, for double-click launch
|-- pom.xml           <- project root (aggregates the modules)
|-- skyvault.config.json        <- server configuration (JVM, HTTP, data, DB)
|-- skyvault.config.schema.json <- JSON Schema for editors
|-- skyvault.config.local.json  <- optional machine-local overrides (gitignored)
|
|-- Web\              <- WEB MODULE
|   `-- src\main\resources\META-INF\resources\
|       |-- index.html          <- GUI skeleton (custom SVG icon sprite)
|       |-- theme.js            <- tiny synchronous theme bootstrap (CSP-safe)
|       |-- style.css           <- four color themes via CSS variables
|       |-- palettes.html       <- visual preview of all four palettes
|       |-- crypto.js           <- Argon2id, HKDF, AES-GCM (WebCrypto + libsodium)
|       |-- app.js              <- SPA logic: drive, libraries, trash, upload
|       |-- robots.txt          <- disallow indexing of the private interface
|       `-- vendor\             <- libsodium (local copy, no CDN)
|
`-- Server\           <- SERVER MODULE
    `-- src\main\
        |-- java\com\skyvault\
        |   |-- ServerApplication.java
        |   |-- api\          <- /api/status, local-only /api/ping
        |   |-- auth\         <- registration, login, crypto bundle
        |   |-- file\         <- file metadata, blobs, trash
        |   |-- backup\       <- server-side LZMA2 backups
        |   |-- session\      <- sessions and endpoint protection
        |   |-- user\         <- user account
        |   |-- concurrency\  <- limit of 256 concurrent requests
        |   |-- config\       <- Spring configuration
        |   `-- error\        <- API error handling
        `-- resources\
            |-- application.properties
            `-- db\migration\        <- Flyway migrations
```

**Why modules instead of a single project?** Web is a separate artifact (a JAR with the site
files). Server depends on Web, so the site is served automatically — without copying files
and without a separate HTTP server. As a bonus, a change in the site's look does not require
rebuilding the server code.

## Architecture

Component view of the running system:

```mermaid
flowchart TB
    subgraph CLIENT["Browser — Web module (Zero-Knowledge boundary)"]
        direction TB
        UI["index.html + style.css<br/>interface"]
        APP["app.js<br/>upload · preview · galleries · trash · search"]
        CRYPTO["crypto.js<br/>Argon2id · HKDF · AES-GCM · HMAC"]
        SODIUM["libsodium.js<br/>local copy"]
        WEBCRYPTO["Web Crypto API"]
        SESSION["tab memory<br/>master key"]
        UI --> APP
        APP --> CRYPTO
        CRYPTO --> SODIUM
        CRYPTO --> WEBCRYPTO
        CRYPTO --> SESSION
    end

    subgraph TRANSPORT["Transport"]
        TLS["HTTPS · TLS<br/>port 8443 · self-signed PKCS12"]
    end

    subgraph SERVER["Server — Spring Boot (Server module)"]
        direction TB
        TOMCAT["Tomcat<br/>512 threads"]
        LIMIT["ConcurrencyLimitFilter<br/>256 slots · HTTP 429"]
        AUTH["AuthInterceptor<br/>skyvault_session cookie"]
        CTRL["AuthController<br/>FileController<br/>StatusController"]
        SERVICES["AuthService · FileService<br/>StorageService · SessionService"]
        TOMCAT --> LIMIT
        LIMIT --> AUTH
        AUTH --> CTRL
        CTRL --> SERVICES
    end

    subgraph STORAGE["Storage"]
        PG[("PostgreSQL<br/>app_user · user_session · stored_file")]
        DISK[("Disk<br/>data/files · encrypted blobs")]
    end

    LAUNCHER["SkyVault.ps1 + mvnw<br/>build · run · test"]
    TESTS["tools\\SkyVault-api-test.ps1<br/>tools\\SkyVault-loadtest.ps1"]

    CRYPTO -- "ciphertext · hashes · wrapped key" --> TLS
    TLS --> TOMCAT
    SERVICES --> PG
    SERVICES --> DISK
    LAUNCHER -.-> TOMCAT
    TESTS -.-> TLS
```

Runtime view — what happens during registration, upload and download:

```mermaid
sequenceDiagram
    autonumber
    participant U as Browser (app.js)
    participant C as crypto.js
    participant S as Server (Spring Boot)
    participant DB as PostgreSQL
    participant D as Disk

    Note over U,C: Sign up
    U->>C: password + salt
    C->>C: Argon2id -> HKDF-SHA256
    C-->>U: authVerifier + wrapped master key + recoveryVerifier
    U->>S: POST /api/auth/register
    S->>DB: INSERT app_user (hashes only)

    Note over U,C: Upload
    U->>C: file content
    C->>C: AES-GCM + HMAC-SHA256
    C-->>U: encrypted blob, encrypted path, pathHash
    U->>S: POST /api/files (multipart)
    S->>DB: INSERT stored_file
    S->>D: write encrypted blob

    Note over U,C: Download
    U->>S: GET /api/files/{pathHash}/content
    S->>DB: SELECT stored_file
    S->>D: read encrypted blob
    S-->>U: encrypted blob
    U->>C: decrypt
    C-->>U: plaintext in the tab only
```

The Server block never receives the password, the master key, plaintext file names or
plaintext content. That is the Zero-Knowledge boundary; the sections below describe each part.

## What each folder does

| Folder / file | Responsibility |
|---|---|
| `SkyVault/` | repository root: launcher, aggregate `pom.xml`, documentation |
| `SkyVault.ps1`, `SkyVault.cmd` | launcher: validates the config, applies JVM flags and starts the modules |
| `skyvault.config.json` | base server config: heap, processors, Tomcat, limits, data paths, DB, sessions, logs |
| `skyvault.config.local.json` | optional machine-local overlay, gitignored; good place for real passwords |
| `skyvault.config.schema.json` | JSON Schema used by editors for validation and completion |
| `tools/` | helper scripts; nothing here is needed to build or run the server |
| `tools/SkyVault-api-test.ps1` | end-to-end API test against a running server |
| `tools/SkyVault-loadtest.ps1` | parallel load test that verifies the 256 limit and HTTP 429 |
| `Web/` | web module: the static interface, packaged as a JAR |
| `Web/.../META-INF/resources/` | `index.html`, `style.css`, `app.js`, `crypto.js`, `vendor/` (libsodium) |
| `Server/` | server module: Spring Boot application; depends on Web |
| `Server/.../com/skyvault/` | backend packages: `api`, `auth`, `file`, `backup`, `plan`, `session`, `user`, `concurrency`, `config`, `error` |
| `Server/.../resources/` | `application.properties` fallbacks and Flyway migrations (`db/migration`) |
| `data/` | runtime directory, gitignored: encrypted blobs in `data/files/u{id}/`, `data/plans.json` and `data/tmp/` |
| `backups/` | runtime directory, gitignored: LZMA2 `.7z` archives and their `.json` metadata |
| `logs/` | runtime log directory, gitignored; rolling `skyvault.log` |

## Technology stack

| Layer | Technology |
|---|---|
| Language | Java 25 (LTS) |
| Backend | Spring Boot 4.1.1 (Spring Web MVC, Spring Data JPA, Actuator) |
| Persistence | Hibernate ORM 7.4.5, `ddl-auto=validate` |
| Database | PostgreSQL 18.6 |
| Migrations | Flyway (`db/migration`) |
| Web container | Apache Tomcat 11.0.24 (embedded) |
| Build | Maven with the `mvnw` wrapper |
| Frontend | plain HTML, CSS and JavaScript; no framework, no build step |
| Browser crypto | Web Crypto API (HKDF-SHA256, AES-GCM) + libsodium.js (Argon2id, local copy) |
| Transport | JSON over HTTPS (TLS); multipart for encrypted uploads |
| Backup compression | Apache Commons Compress + XZ (7z / LZMA2, pure Java) |
| Tests | JUnit 5 / Spring Boot Test, plus PowerShell API and load scripts |

## Running

```powershell
cd SkyVaultV2
.\SkyVault.ps1
```

The launcher supports these modes:

| Mode | Action |
|---|---|
| `run` | build and run the server *(default)* |
| `build` | build all modules (`-SkipTests` skips tests) |
| `test` | run tests |
| `clean` | clean the `target` directories |
| `modules` | show the module list |
| `config` | validate the config and print the effective values and Java command |
| `help` | help |

Useful switches:

| Switch | Meaning |
|---|---|
| `-SkipTests` | build without running tests |
| `-SkipBuild` | with `run`: start the existing JAR without rebuilding |
| `-ConfigFile <path>` | use a different JSON config file |
| `-NoLocalConfig` | ignore `skyvault.config.local.json` |

If PowerShell blocks scripts:

```powershell
powershell -ExecutionPolicy Bypass -File .\SkyVault.ps1 build
```

Maven **is not** required — the project uses the `mvnw.cmd` wrapper, which downloads the right
version by itself. Required: **JDK 25**, **PostgreSQL 18** and a set `JAVA_HOME`.

## Server configuration

Server startup is controlled by `skyvault.config.json` in the project root. The launcher
validates the file, translates the JVM section into real Java flags, resolves relative paths
against the config directory and exports the rest as Spring Boot properties before the JAR
starts.

```
skyvault.config.json         base configuration, committed to the repository
skyvault.config.local.json   optional local overlay, gitignored
skyvault.config.schema.json  JSON Schema for editor validation/completion
```

Precedence, strongest first:

1. environment variables (`SERVER_PORT`, `DB_PASSWORD`, `MAX_CONCURRENT_USERS`, ...),
2. `skyvault.config.local.json`,
3. `skyvault.config.json`,
4. defaults in `Server/src/main/resources/application.properties` (only relevant when the JAR
   is started directly without the launcher).

Show the effective result without starting the server:

```powershell
.\SkyVault.ps1 config
.\SkyVault.ps1 config -ConfigFile .\my-server.json
```

> **RAM and cores are JVM-level settings.** The application cannot change them at runtime.
> `jvm.heapMinMb`, `jvm.heapMaxMb`, `jvm.activeProcessors` and `jvm.garbageCollector` become
> `-Xms`, `-Xmx`, `-XX:ActiveProcessorCount` and the selected GC flag. Changing them always
> requires a restart. Starting the JAR directly with `java -jar` skips these flags; use the
> launcher or pass them manually.

### Listener, threads and connections

| Key | Default | Meaning |
|---|---|---|
| `server.host` | `0.0.0.0` | bind address; `0.0.0.0` means all interfaces |
| `server.port` | `8443` | HTTPS port |
| `server.https` | `true` | TLS on/off (HTTP is only for development or a trusted proxy) |
| `server.threads.max` | `512` | maximum Tomcat request threads |
| `server.threads.minSpare` | `16` | minimum idle Tomcat threads |
| `server.maxConnections` | `8192` | maximum simultaneous TCP connections |
| `server.acceptCount` | `512` | OS accept queue when all threads are busy |
| `server.connectionTimeoutMs` | `20000` | time to wait for the request line/headers |
| `server.keepAliveTimeoutMs` | `20000` | keep-alive idle time |
| `server.maxConcurrentUsers` | `256` | application semaphore for `/api/**` |
| `server.acquireTimeoutMs` | `2000` | wait for a free API slot before HTTP 429 |
| `server.maxHttpRequestHeaderSize` | `16KB` | maximum request header size |
| `server.maxHttpFormPostSize` | `2MB` | maximum classic form body |

### JVM, data and database

| Key | Default | Meaning |
|---|---|---|
| `jvm.heapMinMb` / `jvm.heapMaxMb` | `512` / `2048` | initial and maximum Java heap |
| `jvm.activeProcessors` | `null` | processor count seen by the JVM; `null` = all logical CPUs |
| `jvm.garbageCollector` | `g1` | `g1`, `zgc`, `parallel`, `serial` or `default` |
| `jvm.directMemoryMb` | `null` | optional direct-memory cap |
| `jvm.tempDirectory` | `data/tmp` | `java.io.tmpdir`, also used by multipart uploads |
| `storage.dataDirectory` | `data/files` | encrypted blobs, one `u{id}` directory per user |
| `storage.planStateFile` | `data/plans.json` | plain-text plan mirror |
| `storage.defaultQuotaGb` | `5` | initial quota for a new account |
| `database.host` / `port` / `name` | `127.0.0.1` / `5432` / `skyvault` | PostgreSQL target |
| `database.user` / `password` | `skyvault` / `skyvault` | development credentials |
| `database.poolSize` / `poolMinIdle` | `10` / `2` | HikariCP pool |
| `session.lifetimeDays` | `7` | browser session and cookie lifetime |
| `session.idleTimeoutMinutes` | `10` | automatic sign-out after this much inactivity |
| `session.cookieName` | `skyvault_session` | session cookie name |
| `logging.level` / `logging.file` | `INFO` / `logs/skyvault.log` | root log level and rolling file |

The launcher honours the documented short names (`PORT`, `DB_*`, `MAX_CONCURRENT_USERS`,
`SKYVAULT_DATA_DIR`, ...) and the full Spring form for the remaining properties: uppercase the
property name and replace dots with underscores, for example `server.maxConnections` →
`SERVER_TOMCAT_MAX_CONNECTIONS`. `jvm.extraArgs` is JSON-only.

Put real passwords in `skyvault.config.local.json` or the environment, not in the committed
base file. The local overlay is ignored by Git.

### Live view

`GET /api/system` returns a read-only snapshot of the effective configuration and runtime:
JVM flags, heap usage, CPU load, thread counts, disk space, Tomcat limits, Hikari pool,
session settings and the sanitized database URL. Passwords and session tokens are never
returned, and the endpoint requires a signed-in session. `GET /api/backup` is protected the
same way. `GET /api/status` stays the small concurrency-status endpoint used by the load test.

## Addresses

| Address | Description |
|---|---|
| `https://localhost:8443/` | SkyVault interface |
| `https://localhost:8443/api/status` | server status and concurrency counter |
| `https://localhost:8443/api/system` | effective config, JVM, CPU, memory, disk and pool snapshot (login + server machine only) |
| `https://localhost:8443/api/backup` | backup policy and the archives on disk (login + server machine only) |
| `https://localhost:8443/api/ping?delayMs=500` | local-only simulated delay used by the load test |
| `https://localhost:8443/actuator/health` | application/database health (details hidden) |
| `https://<server-ip>:8443/` | the same interface from another computer in the LAN |

Diagnostics (`/api/system`, `/api/backup`, `/api/ping`) are deliberately limited to loopback.
`/actuator/metrics` is not exposed, and `/actuator/health` returns only the status, not
component details.

The host, port and TLS switch come from `server.host`, `server.port` and `server.https` in
`skyvault.config.json`. The server serves **only HTTPS** by default (there is no HTTP connector).
The development certificate is a self-signed PKCS12 file:
`Server/src/main/resources/skyvault-dev.p12`, alias `skyvault`, password `skyvault`, valid for
10 years. The SAN list contains `localhost`, `127.0.0.1`, `::1`, the computer name and the LAN
address. The browser shows a certificate warning once — choose **Advanced → Proceed**. The page
is then a secure context and Web Crypto works, also from another computer.

> The certificate is for development only. To use the project outside the LAN, replace it with
> a certificate from a trusted CA. Configure it through `tls.keystore` and `tls.keystorePassword`
> in `skyvault.config.json`; `SSL_KEYSTORE_PASSWORD` and `PORT` still work as environment
> overrides.

If another computer cannot connect, allow the port in Windows Firewall (administrator shell).
The rule must match the network profile — `Private` for a home or laboratory network:

```powershell
New-NetFirewallRule -DisplayName "SkyVault HTTPS 8443" -Direction Inbound `
    -Protocol TCP -LocalPort 8443 -Action Allow -Profile Private
```

## Security hardening

- JSON request bodies are capped at **256 KiB** before Jackson reads them; crypto fields on the
  auth request records also have explicit `@Size` limits.
- Auth endpoints use a small per-IP sliding-window limiter: login 20/min, register 10/min,
  recover 10/min, password 10/min, account delete 5/min, crypto material 60/min. Loopback
  gets a 10× development allowance so repeated local test runs do not trip the limiter.
- Responses carry a strict CSP (no inline scripts; `theme.js` is external), HSTS for non-local
  HTTPS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  no-referrer`, `Permissions-Policy`, COOP/CORP and `Cache-Control: no-store` for `/api/**`.
  The CSP allows `wasm-unsafe-eval` because libsodium's WebAssembly build needs it.
- After decrypting a path, the browser recomputes `pathHash` from the plaintext and compares it
  with the server value. A mismatch marks the item unreadable and blocks preview/download.
- Password change and recovery revoke every existing session in the **same transaction** as the
  credential update; the controller only creates the fresh session afterwards.
- PDF preview uses the browser's built-in viewer. The iframe is not sandboxed: Chrome's PDF
  viewer does not render inside a sandboxed frame, and the viewer is already a separate browser
  process; the PDF is never inserted into the application document.
- Diagnostics are local-only. `/actuator/metrics` is not exposed and `/actuator/health` hides
  component details.

## Zero-Knowledge API

The server **does not know the password, the master key or the file names**. All cryptography
happens in the browser:

```
password
  -> Argon2id(salt 16 B, 256 MB)        = seed 32 B
  -> HKDF-SHA256("AuthVerifier")        = authVerifier 32 B   -> the server receives SHA-256
  -> HKDF-SHA256("MasterKey KEK")       = KEK 32 B
masterKey 32 B (random)
  -> HKDF-SHA256("Recovery Verifier v1") = recoveryVerifier 32 B -> the server receives SHA-256
  -> AES-GCM(KEK, iv 12 B)              = wrappedMasterKey 48 B -> the server stores it unchanged
```

The server stores only: the auth and recovery verifier hashes, the salt, the wrapped
master key and encrypted paths. There is **no** column with a plaintext file name.

### Blob format

The client sends the encrypted content as a single chunk:

```
blob = "SKYVAULT-AESGCM-v1\n" (19 B) || IV (12 B) || AES-GCM(master key, content)
```

The header uniquely identifies the format and version, so the IV is part of the blob
and the server does not have to store it anywhere. Version detection is not based on the
file length or on heuristics: decryption reads the magic header, and when it is missing,
it falls back to the old `IV || ciphertext` layout (backward compatibility).

`sizeBytes` is the plaintext size (before encryption), and `storedSizeBytes` — the size of
what actually reached the server (with this convention: `sizeBytes + 47`:
19 B of header + 12 B of IV + 16 B of AES-GCM tag).

The path has a separate `virtualPathIv` field, because its ciphertext and IV are returned
to the client together with the metadata.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/register` | crypto bundle (including `recoveryVerifier`) -> account and session creation |
| `POST` | `/api/auth/login` | verifier -> session; an optional `recoveryVerifier` enrolls legacy accounts |
| `POST` | `/api/auth/recover` | emergency password reset with the email and the verifier from the recovery card |
| `POST` | `/api/auth/password` | re-wrap the master key with a new password (session required) |
| `POST` | `/api/auth/account/delete` | permanently delete the account, all files and sessions (session + current verifier required) |
| `POST` | `/api/auth/settings` | save the encrypted account settings, e.g. the color theme (session required) |
| `POST` | `/api/auth/plan` | renew or switch the storage plan for 30 days: `free` 5 GB, `plus` 200 GB, `pro` 1 TB (session required) |
| `POST` | `/api/auth/logout` | end of session |
| `GET` | `/api/auth/crypto?email=` | salt and wrapped master key |
| `GET` | `/api/auth/me` | profile of the logged-in user |

`/api/auth/crypto` returns material with the correct shape even for a nonexistent address,
so it cannot be used to check which accounts exist.

A session ends after `session.idleTimeoutMinutes` (10 by default) without an authenticated
request. The browser also signs out locally after 10 minutes without mouse, keyboard or
scroll activity, so the interface returns to the login screen even before the next request.

### Changing the master password

`POST /api/auth/password` changes only the wrapper around the master key. The client proves
the current password with its verifier, unwraps the master key with the old KEK and wraps
the same key with a KEK derived from the new password:

```
current password -> Argon2id + HKDF -> KEK_old -> unwrap master key
new password     -> Argon2id + HKDF -> KEK_new -> AES-GCM(KEK_new, master key)
```

The server verifies `currentAuthVerifier`, stores the new salt and wrapped key, and revokes
all sessions of the account; the browser that made the change receives a fresh cookie.
The master key itself never changes, so `pathHash` values, encrypted paths and every file
blob remain valid — nothing is re-encrypted.

### Emergency password reset

The **Forgot your password? Use a recovery card** link on the sign-in screen opens a modal
that asks for the account email, the master key printed on the recovery card and a new
password. The client derives `recoveryVerifier` from the master key:

```
recoveryVerifier = HKDF-SHA256(masterKey, salt="SkyVault HKDF v1",
                              info="SkyVault Recovery Verifier v1", 32 B)
```

Registration sends this verifier; the server stores only its SHA-256 hash. `POST
/api/auth/recover` takes the email, the verifier and a fresh crypto bundle: the new
password salt, the new auth verifier and the same master key wrapped with a KEK derived
from the new password. The server compares the verifier, replaces the auth hash and the
wrapper, revokes every old session and opens a new one. The password and master key never
leave the browser, and files, encrypted paths and `pathHash` values are untouched.

The UI changes only the password wrapper. If the **master key itself leaked**, resetting
the password is not enough: anyone holding that key can still decrypt existing blobs.
Rotating the master key and re-encrypting every file is a separate, not-yet-implemented
operation. Treat a card that was copied or pasted anywhere as compromised.

Accounts created before recovery support have `recovery_verifier_hash = NULL`. They enroll
automatically on the first successful password login, because the browser also sends the
recovery verifier derived from the master key. This cannot be triggered from a stolen
session: login requires the password-derived auth verifier. Until that first login, an
old account cannot use the card reset — sign in once with the current password, or delete
the empty account and register again.

### Deleting an account

`POST /api/auth/account/delete` takes `currentAuthVerifier`, so a stolen session alone cannot
erase the account. After the password check the server deletes `data/files/u{id}` recursively,
deletes the account row (the database cascades to `stored_file` and `user_session`), clears the
cookie and refreshes the plan-state mirror. The email is released immediately.

Deletion is permanent and there is no recovery. Registering the same email again creates a new
account with a **new master key** and a new recovery card; the old key cannot open the new
files. Server-side backups made before the deletion may retain encrypted copies until their
retention period ends, and if the old master key leaked those copies remain readable with it.
The UI label is **Delete account**, followed by a confirmation email, the current password and
an explicit checkbox.

### Files (require a session)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/files` | list of active files and folders |
| `GET` | `/api/files/trash` | trash contents |
| `POST` | `/api/files` | file registration (multipart: metadata + encrypted blob) |
| `POST` | `/api/folders` | create a folder |
| `GET` | `/api/files/{pathHash}/content` | download the encrypted blob |
| `POST` | `/api/files/{pathHash}/move` | rename or move |
| `POST` | `/api/files/{pathHash}/trash` | move to trash |
| `POST` | `/api/files/{pathHash}/restore` | restore from trash |
| `POST` | `/api/files/{pathHash}/star` | mark with a star |
| `DELETE` | `/api/files/{pathHash}` | permanent delete (trash only) |

`pathHash` is `HMAC-SHA256(masterKey, "SkyVault path v1:" + path)` in hex form.
It is deterministic, so the server can search and detect conflicts without knowing the path.
The HMAC key is different for every user, so the same names cannot be correlated
across accounts.

Full flow test: `.\tools\SkyVault-api-test.ps1` (the server must be running). The script accepts the
development certificate automatically.

## Interface (GUI)

The site is plain HTML/CSS/JS served from the `Web` module — no framework and no
frontend build process. The layout and mechanics were carried over from the old project
(C#/Angular), but the code and the look are new. The default palette, **Mono**, is a
grayscale scale from `#0a0a0a` to `#ffffff`; the sun icon in the top bar switches between
four palettes (Mono, Nord, Forest, Amber), and the choice is encrypted in the browser
with a key derived from the master key, then stored in the account
(`app_user.encrypted_settings`) with a `localStorage` cache for instant loading.
`palettes.html` shows all four side by side. The icons are a custom SVG sprite
(`currentColor`), with no external sets.

Views:

| View | Contents |
|---|---|
| Home / My Drive | folders and files of the selected level, breadcrumbs |
| Computers | information about the current session and the rule for unlocking on the device |
| Documents, Images, Videos, Music | libraries filtered by extension; Images, Videos and Music open as a media gallery |
| Recent | the 60 newest files from the whole drive |
| Starred | files and folders with a star |
| Trash | restore and permanent delete |
| Storage | quota usage, largest files, encryption overhead |
| Settings / Plans | three storage plans (Free 5 GB, Plus 200 GB, Pro 1 TB), 30-day access, current usage and one-click renewal |

Mechanics:

- **Upload** — with a button, by dragging files or a whole folder onto the workspace,
  or as a whole directory (`Upload folder` in the right-click menu). A dropped folder
  keeps its internal structure, including subfolders. A file is encrypted in the tab
  and only then sent; a name conflict is resolved automatically (`note (1).txt`).
  There is no per-file size limit on the server; the account quota is the only storage
  cap, and very large files are still bounded by the browser's available memory. The quota
  is reserved atomically against the encrypted bytes actually received, not the plaintext
  size declared by the client. Upload uses `XMLHttpRequest.upload.onprogress`, so each item
  shows a percentage, transferred bytes and a progress bar while it is being sent.
- **Download and preview** — a download decrypts the blob in the browser. Preview supports
  images, videos, audio, PDF and text (`text/plain` and common code extensions).
- **Media galleries** — Images, Videos and Music open in a gallery grid by default.
  Photos are rasterized to WebP thumbnails with Canvas, videos show a poster frame from
  the first seconds together with their duration, and audio uses embedded cover art
  (ID3/FLAC/MP4) or a generated waveform. Decryption and rendering happen only in the
  tab: there is no ffmpeg or server-side media processing. Thumbnails load lazily (two
  jobs at a time) and stay in an in-memory cache of 80 items; files larger than 48 MB
  (images), 96 MB (videos) or 32 MB (audio) keep a styled placeholder. The grid/list
  choice is remembered separately for each library (`skyvaultViewMode:images`, etc.).
- **Names and folders** — rename, move (also by dragging onto a folder),
  folder creation. A folder is moved together with its entire contents.
- **Account** — the account menu downloads the recovery card and changes the master
  password. Changing it re-wraps the master key only; files are not re-encrypted. A persistent
  banner in the drive reminds the user until the recovery card is downloaded or marked
  `I saved it`; the flag is kept per account in `localStorage` and the card can always be
  downloaded again from the account menu. Password fields have a show/hide eye toggle that
  resets when the dialog closes. The sign-in screen has a **Forgot your password? Use a
  recovery card** link: enter the email and the master key from the card to set a new password
  without losing files. The account menu also has **Delete account**: after confirming the
  email, the current password and a warning checkbox, it wipes the files and account; the
  sign-up form reopens with the same email and a fresh registration creates a new master key
  and recovery card.
- **Trash** — move, restore and permanent delete; empty everything.
- **Context menu** (right mouse button) — open/preview, download, star, rename,
  move, details, trash; on an empty area — new folder, upload files and a directory, refresh.
- **Color themes** — the sun icon opens a picker: Mono (default), Nord, Forest and Amber.
  The selection applies instantly, is cached in `localStorage`, and is saved to the account
  as an encrypted blob (`POST /api/auth/settings`), so the server never learns the chosen
  theme, and the same user sees it on every device after signing in.
- **Plans and expiry** — every plan is free and lasts **30 days** from the moment it is chosen.
  The server owns the plan: it keeps `plan_started_at` / `plan_expires_at` in PostgreSQL and
  writes a plain-text mirror with the plan, both dates and the active flag to
  `data/plans.json` (no passwords, verifier hashes or keys). When the date passes, the server
  marks the account inactive: `/api/auth/me` reports `planActive: false`, file and folder
  endpoints return HTTP 403 with `PLAN_EXPIRED`, and the interface switches to the plans
  screen with an **Account disabled** banner. Choosing any plan (including the current one)
  starts a new 30-day period and unlocks the drive.
- **Shortcuts** — `Ctrl+F` search, `F2` rename, `Delete` to trash, `Enter` open.

The master key lives only in the tab's JavaScript memory: closing or reloading the tab
forgets the key, and opening SkyVault in a new tab asks for the password ("unlock the
drive") — the server session is still valid, but no one can recreate the key without the
password or the recovery card. After registration the client downloads a **recovery card**
with the master key; keep it offline. With the card, the sign-in screen can set a new
password without re-encrypting files; without both the password and the card, the data
cannot be recovered.

Web Crypto requires a secure context. SkyVault always runs over HTTPS — also on `localhost` —
so Argon2id, HKDF and AES-GCM work both on the server machine and on another computer in the
LAN. Plain HTTP is not served at all.

Static resources are served with `Cache-Control: no-store`. Reason: Spring Boot packs
JAR entries with the date 1980-02-01 (reproducible builds), so the browser would get `304`
and keep the old interface after an update.

## Concurrency limit

The server handles **at most 256 users** at the same time.

The mechanism has two layers:

1. **Tomcat thread pool** — `server.threads.max` (512 by default). Deliberately more than 256:
   the surplus traffic reaches the application semaphore and is rejected quickly, instead of
   waiting silently in the connector queue.
2. **Application semaphore** — `ConcurrencyLimiter` with `server.maxConcurrentUsers` slots
   (256 by default). Requests to `/api/**` take a slot for the duration of handling. When all
   256 are taken, a request waits `server.acquireTimeoutMs` (2000 ms by default) and then gets
   **HTTP 429 Too Many Requests**.

Requests for static files and `/actuator/**` are **not** counted — thanks to that the site
always loads, and monitoring works even under full load.

Measured with `.\tools\SkyVault-loadtest.ps1 -Requests 640 -DelayMs 3000`: 427 x `200`, 213 x `429`,
peak load 256.

Relevant keys in `skyvault.config.json`:

```json
{
  "server": {
    "threads": { "max": 512, "minSpare": 16 },
    "maxConnections": 8192,
    "acceptCount": 512,
    "maxConcurrentUsers": 256,
    "acquireTimeoutMs": 2000
  }
}
```

They can be overridden without editing the file:

```powershell
$env:MAX_CONCURRENT_USERS = 32
.\SkyVault.ps1
```

`.\SkyVault.ps1 config` prints the effective values before launch.

## Database

The `skyvault` database and the `skyvault` role must exist:

```sql
CREATE ROLE skyvault LOGIN PASSWORD 'skyvault';
CREATE DATABASE skyvault OWNER skyvault;
```

Default connection: `127.0.0.1:5432 / skyvault`, user `skyvault`, password `skyvault`.
Configure it through `database.host`, `database.port`, `database.name`, `database.user`,
`database.password`, `database.poolSize` and the timeout keys in `skyvault.config.json`.
Environment variables still win: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`,
`DB_POOL_SIZE`, `DB_POOL_MIN_IDLE`, `DB_CONNECTION_TIMEOUT_MS`, `DB_IDLE_TIMEOUT_MS`,
`DB_MAX_LIFETIME_MS`.

> The `skyvault` password is a **development-only** value. Before deployment, put the real one
> in `skyvault.config.local.json` (gitignored) or `DB_PASSWORD` from outside the repository.

Flyway migrations live in `Server/src/main/resources/db/migration`. The schema is described by
`V1__init_schema.sql` (tables `app_user`, `user_session`, `stored_file`),
`V2__add_user_theme.sql` (the initial plaintext theme preference),
`V3__encrypt_user_settings.sql` (encrypted `app_user.encrypted_settings` / `settings_iv`;
the plaintext `theme` column is removed), `V4__add_user_plan.sql`
(the `app_user.plan` field with the `free` / `plus` / `pro` values) and
`V5__add_plan_expiry.sql` (`plan_started_at` / `plan_expires_at`; existing accounts get
30 days from the migration).

Flyway **is needed**: `spring.jpa.hibernate.ddl-auto=validate` checks at startup
whether the entities match the schema. Without migrations, adding a new entity would make it
impossible to start the application.

Rule: `V1__...` files are not edited after being executed on the database — every change is a new file
with the next number.

### File storage

Encrypted blobs go to `data/files/u{id}/`. The server writes the bytes exactly in the form
in which it received them from the client — it has no key, so it cannot read them.

The server also writes `data/plans.json`, a plain-text snapshot of plan state:
`userId`, `email`, `plan`, `planStartedAt`, `planExpiresAt`, `active` and `secondsLeft`.
It deliberately contains **no** password verifier, wrapped master key or encrypted settings.
The file is refreshed at startup, after every plan change or registration, and every 30 s
when an account expires. PostgreSQL remains the source of truth; the file is the readable,
server-owned plan record and an audit trail.

The `data/` directory is in `.gitignore`.

| Variable | Config key | Default | Meaning |
|---|---|---|---|
| `SKYVAULT_STORAGE_DIRECTORY` (alias `SKYVAULT_DATA_DIR`) | `storage.dataDirectory` | `data/files` | directory for blobs |
| `SKYVAULT_STORAGE_PLAN_STATE_FILE` (alias `SKYVAULT_PLAN_FILE`) | `storage.planStateFile` | `data/plans.json` | plain-text plan state file |
| `SKYVAULT_STORAGE_PLAN_STATE_REFRESH_MS` (alias `PLAN_STATE_REFRESH_MS`) | `storage.planStateRefreshMs` | `30000` | how often the expiry state is checked/written |
| `SKYVAULT_STORAGE_DEFAULT_QUOTA_GB` (alias `DEFAULT_QUOTA_GB`) | `storage.defaultQuotaGb` | `5` | space limit per new account |
| `JAVA_TMP_DIR` | `jvm.tempDirectory` | `data/tmp` | JVM and multipart temporary directory |

The launcher resolves relative paths against the config file's directory and creates the
directories before the JVM starts, so running from another working directory does not move the
data.

### Server-side backups

The server creates the backups itself. Nothing is installed in Windows Task Scheduler and no
external 7-Zip binary is used: `BackupService` writes 7z archives with LZMA2 compression through
Apache Commons Compress and XZ, entirely in Java. The daily run, retention and archive
verification are part of the Spring application, so they work whenever the server is running.

Default policy:

| Key | Default | Meaning |
|---|---|---|
| `backup.enabled` | `true` | enable the automatic backup |
| `backup.schedule.time` | `00:00` | local server time of the daily run |
| `backup.retention.copies` | `2` | number of newest archives kept |
| `backup.compression.level` | `9` | LZMA2 level (0–9; 9 is the strongest) |
| `backup.compression.dictionaryMb` | `64` | LZMA2 dictionary size in MB |
| `backup.directory` | `backups` | archive and metadata directory |
| `backup.includeDatabase` | `true` | `pg_dump` custom-format dump |
| `backup.includeFiles` | `true` | encrypted blobs from `storage.dataDirectory` |
| `backup.includePlanState` | `true` | `storage.planStateFile` |
| `backup.verifyAfterCreate` | `true` | read the archive back and verify CRC checksums |
| `backup.catchUp` | `true` | startup catch-up when the newest archive is older than 24 h |
| `backup.pgDumpPath` | `null` | `pg_dump` path or PostgreSQL `bin` directory; `null` = PATH / Program Files |

The schedule is stored as `HH:mm`; the launcher translates it to the Spring cron expression
`SKYVAULT_BACKUP_CRON` (`0 minute hour * * *`). The environment variables are named
`SKYVAULT_BACKUP_ENABLED`, `SKYVAULT_BACKUP_DIRECTORY`, `SKYVAULT_BACKUP_KEEP_COPIES`,
`SKYVAULT_BACKUP_COMPRESSION_LEVEL`, `SKYVAULT_BACKUP_DICTIONARY_MB`,
`SKYVAULT_BACKUP_INCLUDE_DATABASE`, `SKYVAULT_BACKUP_INCLUDE_FILES`,
`SKYVAULT_BACKUP_INCLUDE_PLAN_STATE`, `SKYVAULT_BACKUP_VERIFY_AFTER_CREATE`,
`SKYVAULT_BACKUP_CATCH_UP` and `SKYVAULT_BACKUP_PG_DUMP_PATH`.

Layout of every archive:

```
<user files — the same relative paths as in data/files>
.skyvault-backup/database.dump
.skyvault-backup/plans.json
.skyvault-backup/manifest.json
.skyvault-backup/RESTORE.txt
```

A `.json` sidecar next to each archive records the SHA-256, size, creation time, kind and
component list. After a successful run the server deletes the oldest archives above the
retention limit. If the database is included and `pg_dump` fails, the whole run fails and no
incomplete archive is left behind. `pg_dump` comes from the PostgreSQL client tools; the
default detection checks `PATH` and `C:\Program Files\PostgreSQL\*\bin`.

`GET /api/backup` returns the effective policy, whether a backup is currently running, and all
archives with their metadata. Like `/api/system`, it requires a signed-in session.

Restore (stop the server first):

```powershell
# 1. user files
7z x backups\skyvault-20261025-000000.7z -odata\files -x!.skyvault-backup

# 2. database (password is not stored in the archive)
$env:PGPASSWORD = 'skyvault'
pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error `
    --host 127.0.0.1 --port 5432 --username skyvault --dbname skyvault `
    .skyvault-backup\database.dump

# 3. plan state
Copy-Item .skyvault-backup\plans.json data\plans.json
```

Use any 7-Zip-compatible extractor; the project no longer ships `7zr.exe`. The manifest and the
sidecar contain the checksums needed to confirm that the restored dump and plan file are intact.

## Tests

```powershell
.\SkyVault.ps1 test
```

The current suite has **19 tests**:

- `ServerApplicationTests` — whether the Spring context starts (configuration, database, Flyway).
- `BackupServiceTests` — LZMA2 archive contents, metadata, checksums and the two-copy retention.
- `ConcurrencyLimiterTests` — whether the concurrency limit is actually not exceeded
  with 200 parallel requests.
- `CryptoPackageTests` — recovery verifier shape, hashing and matching without storing
  the secret.
- `SessionPropertiesTests` — cookie/session configuration validation.
- `StorageServiceTests` — account deletion removes only that user's blob directory and is
  safe to repeat.
- `AppUserPlanTests` — plan dates, active/expired state and quota-related account logic.

## Server concurrency test

A separate tool to check the 256 limit on a running server. Run it from the server machine:
`/api/ping` is local-only on purpose, so a remote client cannot hold slots with a simulated delay.

```powershell
.\tools\SkyVault-loadtest.ps1                            # 320 requests, default limit 256
.\tools\SkyVault-loadtest.ps1 -Requests 40 -DelayMs 3000 # quick verification of the 429 path
```

The script sends real parallel connections and counts `200` and `429` responses. It accepts the
development certificate automatically. `DelayMs` must be greater than `acquire-timeout-ms`
(2000 ms by default) — otherwise the excess will wait for a free slot and get `200` instead
of `429`.

Why is this not on the site? A browser opens only a few connections at a time to a single
server, so the 256-slot limit cannot be filled from the browser.

## Next steps

1. ~~Database schema design for the Zero-Knowledge architecture~~ — done (`V1__init_schema.sql`).
2. ~~Registration and login~~ — done.
3. ~~Client-side encryption in the browser (AES-GCM, Argon2id, HKDF) and the browsing GUI~~ — done (`Web` module).
4. Functional tests and evaluation of system operation — required in the thesis plan.
