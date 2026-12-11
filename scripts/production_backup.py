"""Owner-operated Production backup and isolated PostgreSQL recovery."""
import argparse
import configparser
import contextlib
from functools import cache
import getpass
import hashlib
from http.client import HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import warnings
from datetime import datetime, timezone
from urllib.parse import quote, urlencode


ROOT = Path(__file__).resolve().parents[1]
LOCAL = Path.home() / "Backups/Italiano-in-Pratica"
CONFIG = Path.home() / ".config/rclone/italiano-in-pratica.conf"
REMOTE = "italiano-production-drive"
DRIVE_ACCOUNT = "guerra.dev.it@gmail.com"
RCLONE_SHARED_CLIENT = "202264815644.apps.googleusercontent.com"
DRIVE_FOLDERS = ("Italiano-in-Pratica", "Production-Backups")
REF = "xeewzoqpwbycllxttmue"
HOST = "aws-1-eu-central-1.pooler.supabase.com"
USER = f"postgres.{REF}"
INITIAL = "production-20261130T162206Z"
INITIAL_SHA = "477df62f41eef0c952ca183badc82a852165f1143fd08d104dfe7a8f57c7b579"
ARCHIVE = "italiano-in-pratica-production.tar.gz.cms"
CERT = "recovery-recipient.pem"
PROTECTED_KEY = "production-recovery-key.pkcs8.pem"
CERT_SHA = "3bedb6c4f9072db67584726e1ee35d1ebe73a15f61c3d3e2f912da33c6d6c6d9"
RECEIPT_SHA = "cb34b11fe769dbc3a145e493750b636b5b0d25642cb48d1f55c917291e2b7a51"
SUMS = "SHA256SUMS"
IMAGE = "public.ecr.aws/supabase/postgres:17.12.0.002"
KEY_LABEL = "italiano-in-pratica-production-backup"
KEY_ACCOUNT = "20261130T162206Z"
SQL_FILES = (
    "roles.sql", "auth-schema.sql", "schema.sql", "ledger-schema.sql",
    "data.sql", "ledger-data.sql", "auth-profile-trigger.sql",
)
TABLES = {
    "auth.identities", "auth.users", "private.admin_transport_gate",
    "private.publication_receipts", "private.question_version_keys",
    "private.question_versions", "private.revision_question_memberships",
    "private.revision_storage", "private.revision_validation",
    "public.attempt_answers", "public.attempts", "public.edition_revisions",
    "public.profiles", "public.quiz_editions", "public.quizzes",
    "public.revision_answer_keys", "public.revision_questions",
    "supabase_migrations.schema_migrations",
}
COPY = re.compile(rb'^COPY "([a-z_]+)"\."([a-z_]+)" \(("[a-z_]+"(?:, "[a-z_]+")*)\) FROM stdin;\r?\n$')
SHA = re.compile(r"[0-9a-f]{64}")
SNAPSHOT = re.compile(r"production-[0-9]{8}T[0-9]{6}Z")
DOCKER_ENV = {k: v for k, v in os.environ.items() if not k.startswith(("DOCKER_", "PG"))}


class BackupError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise BackupError(message)


def run(command, description, *, input=None, stdout=subprocess.PIPE, env=None, cwd=None):
    try:
        result = subprocess.run(
            command, input=input, stdout=stdout, stderr=subprocess.DEVNULL,
            env=env, cwd=cwd, check=False,
        )
    except FileNotFoundError:
        raise BackupError(f"{command[0]} is required for {description}.") from None
    require(result.returncode == 0, f"{description} failed (exit {result.returncode}).")
    return result.stdout


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def outside_git(path):
    path = path.expanduser().resolve()
    require(not path.is_relative_to(ROOT), "Use a private path outside the repository.")
    return path


def private_file(path):
    path = outside_git(path)
    mode = path.stat().st_mode
    require(stat.S_ISREG(mode) and mode & 0o077 == 0 and path.stat().st_uid == os.getuid(),
            "Use an owner-only file outside the repository (mode 0600 or 0400).")
    return path


def snapshot_name(value):
    require(SNAPSHOT.fullmatch(value), "Use a snapshot name such as " + INITIAL + ".")
    return value


def verify_digest(directory, trusted):
    require(SHA.fullmatch(trusted), "Supply the trusted SHA-256 from the separate operator record.")
    expected = f"{trusted}  {ARCHIVE}"
    require((directory / SUMS).read_text().strip() == expected,
            "The archive checksum manifest disagrees with the trusted digest.")
    require(digest(directory / ARCHIVE) == trusted, "The encrypted archive SHA-256 does not match.")
    require(digest(directory / CERT) == CERT_SHA, "The recipient certificate does not match.")
    print("Encrypted archive SHA-256 matches the trusted digest.", flush=True)


def remote_files(snapshot):
    metadata = "restore-verification.json" if snapshot == INITIAL else "backup-metadata.json"
    return (ARCHIVE, CERT, SUMS, metadata)


def oauth_config(path):
    parser = configparser.ConfigParser(interpolation=None)
    parser.read(path)
    require(parser.sections() == [REMOTE] and not parser.defaults(),
            f"Configure the dedicated private rclone remote {REMOTE}.")
    options = dict(parser[REMOTE])
    oauth_options = {"type", "scope", "token", "client_id", "client_secret"}
    require(options.get("type") == "drive" and options.get("scope") == "drive.file"
            and options.get("token")
            and not any(value for name, value in options.items() if name not in oauth_options),
            "Use the dedicated My Drive OAuth remote with the drive.file scope.")
    client_id = options.get("client_id", "")
    require(client_id.endswith(".apps.googleusercontent.com") and client_id != RCLONE_SHARED_CLIENT
            and options.get("client_secret"),
            "Configure a dedicated Google Desktop OAuth client for Production backups.")
    require(json.loads(options["token"]).get("refresh_token"),
            "The dedicated Google OAuth authorization is missing an offline refresh token.")
    return {name: value for name, value in options.items() if name in oauth_options}


class ProductionDrive:
    def __init__(self, config):
        self.config = config
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("RCLONE_")}

    def rclone(self, *args, root=None):
        command = ["rclone", "--config", str(self.config), "--ask-password=false",
                   "--contimeout", "15s", "--timeout", "60s", "--retries", "2",
                   "--drive-skip-shortcuts"]
        if root:
            command.extend(["--drive-root-folder-id", root])
        return run([*command, *args], f"Google Drive {args[0]}", env=self.env)

    def api(self, resource, fields):
        token = json.loads(oauth_config(self.config)["token"])
        access_token = token.get("access_token")
        require(isinstance(access_token, str) and access_token,
                "The Google Drive OAuth credentials could not be verified.")
        conn = HTTPSConnection("www.googleapis.com", timeout=15)
        try:
            path = f"/drive/v3/{resource}?" + urlencode({"fields": fields})
            conn.request("GET", path, headers={"Authorization": f"Bearer {access_token}"})
            result = conn.getresponse()
            require(result.status == 200,
                    f"Google Drive could not verify the account or folder (HTTP {result.status}).")
            return json.load(result)
        except (OSError, HTTPException):
            raise BackupError("Google Drive identity or ownership verification failed.") from None
        finally:
            conn.close()

    def listing(self, root):
        return json.loads(self.rclone("lsjson", f"{REMOTE}:", root=root))

    def private_item(self, entry):
        item_id = entry.get("ID")
        require(isinstance(item_id, str) and item_id, "Google Drive did not identify a backup item.")
        info = self.api(f"files/{quote(item_id, safe='')}", "ownedByMe,shared,trashed,mimeType")
        require(info.get("ownedByMe") is True and info.get("shared") is False
                and info.get("trashed") is False
                and (info.get("mimeType") == "application/vnd.google-apps.folder") == entry["IsDir"],
                f"Google Drive item {entry['Name']} must be privately owned by {DRIVE_ACCOUNT}.")
        return item_id

    def folder(self, name, root, *, create=False):
        def match():
            return [entry for entry in self.listing(root) if entry["Name"] == name]

        entries = match()
        if not entries and create:
            self.rclone("mkdir", f"{REMOTE}:{name}", root=root)
            entries = match()
        require(len(entries) == 1 and entries[0]["IsDir"],
                f"Expected one Google Drive folder named {name}.")
        return self.private_item(entries[0])

    def snapshot(self, snapshot, *, create=False):
        root = None
        for name in (*DRIVE_FOLDERS, snapshot):
            root = self.folder(name, root, create=create)
        return root


@contextlib.contextmanager
def verified_drive():
    require(CONFIG.is_file(), f"Connect the private Google Drive remote first ({CONFIG}).")
    options = oauth_config(private_file(CONFIG))
    with tempfile.TemporaryDirectory(prefix="iip-drive-session-") as work:
        config = Path(work) / "drive.conf"
        parser = configparser.ConfigParser(interpolation=None)
        parser[REMOTE] = options
        with os.fdopen(os.open(config, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as handle:
            parser.write(handle)
        # Bind verification and transfers to the same private OAuth configuration.
        drive = ProductionDrive(config)
        drive.rclone("about", f"{REMOTE}:")
        identity = drive.api("about", "user(emailAddress)")
        email = identity.get("user", {}).get("emailAddress")
        require(isinstance(email, str) and email.casefold() == DRIVE_ACCOUNT,
                f"Google Drive account verification failed. Authorize {DRIVE_ACCOUNT} before transferring backups.")
        print(f"Google Drive account verified: {DRIVE_ACCOUNT}.", flush=True)
        yield drive


def download(drive, snapshot, directory, root=None):
    if root is None:
        root = drive.snapshot(snapshot)
    files = remote_files(snapshot)
    listing = drive.listing(root)
    names = [entry["Name"] for entry in listing if not entry["IsDir"]]
    require(len(names) == len(set(names)) == len(listing)
            and set(files) <= set(names) <= set(files) | {PROTECTED_KEY},
            "The Google Drive snapshot is incomplete or contains unexpected or duplicate entries.")
    for entry in listing:
        drive.private_item(entry)
    for name in names:
        drive.rclone("copyto", f"{REMOTE}:{name}", str(directory / name), root=root)
    if PROTECTED_KEY in names:
        check_protected_key((directory / PROTECTED_KEY).read_bytes())
    print("Retrieved the encrypted snapshot through the Google Drive API.", flush=True)


def validate_upload_metadata(directory, snapshot):
    metadata = json.loads((directory / "backup-metadata.json").read_text())
    require(metadata.keys() == {"projectRef", "postgresRegion", "sourceRevision", "supabaseCli",
                                "postgresImage", "migrationCount", "recoveryRunbook", "snapshot"}
            and metadata["projectRef"] == REF and metadata["postgresRegion"] == "eu-central-1"
            and re.fullmatch(r"[a-f0-9]{40}", metadata["sourceRevision"])
            and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", metadata["supabaseCli"])
            and metadata["postgresImage"] == IMAGE and metadata["snapshot"] == snapshot
            and isinstance(metadata["migrationCount"], int) and not isinstance(metadata["migrationCount"], bool) and metadata["migrationCount"] > 0
            and metadata["recoveryRunbook"] == "docs/production-release.md#google-drive-backup-and-recovery",
            "The snapshot metadata differs from the approved public operational fields.")


def upload(snapshot, directory, trusted):
    staged_key = LOCAL / PROTECTED_KEY
    if staged_key.exists():
        staged_key = private_file(staged_key)
        check_protected_key(staged_key.read_bytes())
    else:
        staged_key = None
    verify_digest(directory, trusted)
    if snapshot == INITIAL:
        require(digest(directory / "restore-verification.json") == RECEIPT_SHA,
                "The isolated restore receipt does not match.")
    else:
        validate_upload_metadata(directory, snapshot)
    with verified_drive() as drive:
        root = drive.snapshot(snapshot, create=True)
        if not drive.listing(root):
            for name in remote_files(snapshot):
                drive.rclone("copyto", "--immutable", "--checksum", str(directory / name),
                             f"{REMOTE}:{name}", root=root)
        with tempfile.TemporaryDirectory(prefix="iip-drive-check-") as work:
            downloaded = Path(work)
            download(drive, snapshot, downloaded, root=root)
            verify_digest(downloaded, trusted)
            for name in remote_files(snapshot):
                require(digest(downloaded / name) == digest(directory / name),
                        "The Drive copy and the local snapshot differ. The local snapshot was preserved.")
            if staged_key:
                remote_key = downloaded / PROTECTED_KEY
                if not remote_key.exists():
                    upload_protected_key(drive, root, staged_key)
                    retrieve_protected_key(drive, root, remote_key)
                require(digest(remote_key) == digest(staged_key),
                        "The Drive recovery-key package differs from the verified local package.")
    print(f"Google Drive upload verified for {snapshot}. Local snapshot preserved.", flush=True)


def keychain_key():
    key = run(
        ["security", "find-generic-password", "-s", KEY_LABEL, "-a", KEY_ACCOUNT, "-w"],
        "local macOS Keychain access",
    ).strip()
    if not key.startswith(b"-----BEGIN "):
        key = bytes.fromhex(key.decode())
    return private_key_bytes(key)


def private_key_bytes(key):
    require(len(key) <= 4096 and key.startswith(b"-----BEGIN ") and b"PRIVATE KEY-----" in key,
            "The recovery credential must be a compatible private PEM key.")
    return key


def prompt_passphrase(*, confirm=False):
    try:
        # Refuse the getpass fallback to echoed input when no terminal is available.
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            phrase = getpass.getpass("Recovery key passphrase: ")
            if confirm:
                require(len(phrase) >= 20, "Choose at least 20 characters from a strong random passphrase.")
                require(phrase == getpass.getpass("Confirm recovery key passphrase: "),
                        "The passphrases did not match.")
    except getpass.GetPassWarning:
        raise BackupError("Run this command in an interactive terminal for hidden passphrase entry.") from None
    data = phrase.encode("utf-8")
    require(0 < len(data) <= 512 and not any(value in data for value in (b"\n", b"\r", b"\0")),
            "Use a one-line passphrase of at most 512 UTF-8 bytes.")
    return data


def check_protected_key(key):
    require(len(key) <= 8192 and re.fullmatch(
        rb"-----BEGIN ENCRYPTED PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+"
        rb"-----END ENCRYPTED PRIVATE KEY-----\n?", key
    ), "Expected a passphrase-encrypted PKCS#8 PEM.")
    fields = run(["openssl", "asn1parse", "-inform", "PEM"], "PKCS#8 protection check", input=key)
    objects = re.findall(rb"OBJECT\s+:(\S+)", fields)
    iterations = re.findall(rb"INTEGER\s+:([0-9A-Fa-f]+)", fields)
    require(objects == [b"PBES2", b"PBKDF2", b"hmacWithSHA256", b"aes-256-cbc"]
            and iterations == [b"0F4240"],
            "Expected PBKDF2-HMAC-SHA256 (1,000,000 iterations) and AES-256 PKCS#8 protection.")


def pkcs8(key, password, *, encrypt):
    reader, writer = os.pipe()
    try:
        try:
            os.write(writer, password + b"\n")
        finally:
            os.close(writer)
        if encrypt:
            flags = ["-topk8", "-v2", "aes-256-cbc", "-v2prf", "hmacWithSHA256",
                     "-iter", "1000000", "-passin", "pass:", "-passout", f"fd:{reader}"]
        else:
            check_protected_key(key)
            flags = ["-passin", f"fd:{reader}"]
        result = subprocess.run(["openssl", "pkcs8", *flags], input=key,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                pass_fds=(reader,), check=False)
        require(result.returncode == 0,
                "Could not protect or unlock the recovery key. Check your passphrase and OpenSSL support.")
        if encrypt:
            check_protected_key(result.stdout)
            return result.stdout
        return private_key_bytes(result.stdout)
    finally:
        os.close(reader)


def upload_protected_key(drive, root, path):
    check_protected_key(path.read_bytes())
    drive.rclone("copyto", "--immutable", "--checksum", str(path),
                 f"{REMOTE}:{PROTECTED_KEY}", root=root)


def retrieve_protected_key(drive, root, path):
    entries = [entry for entry in drive.listing(root) if entry["Name"] == PROTECTED_KEY]
    require(len(entries) == 1 and not entries[0]["IsDir"],
            "Expected one private encrypted key package on Drive.")
    drive.private_item(entries[0])
    drive.rclone("copyto", f"{REMOTE}:{PROTECTED_KEY}", str(path), root=root)
    check_protected_key(path.read_bytes())


def protect_recovery_key():
    with tempfile.TemporaryDirectory(prefix="iip-protect-key-") as work, verified_drive() as drive:
        directory = Path(work)
        root = drive.snapshot(INITIAL)
        download(drive, INITIAL, directory, root=root)
        verify_digest(directory, INITIAL_SHA)

        remote_key = directory / PROTECTED_KEY
        staged_key = LOCAL / PROTECTED_KEY
        existing_remote = remote_key.exists()
        if existing_remote or staged_key.exists():
            package = (remote_key if existing_remote else private_file(staged_key)).read_bytes()
            if staged_key.exists():
                require(private_file(staged_key).read_bytes() == package,
                        "The local and Drive recovery key packages differ.")
            password = prompt_passphrase()
        else:
            password = prompt_passphrase(confirm=True)
            package = pkcs8(keychain_key(), password, encrypt=True)
        with decrypt(directory, pkcs8(package, password, encrypt=False), subprocess.DEVNULL):
            pass

        if not existing_remote:
            candidate = directory / "protected-key-upload.pem"
            candidate.write_bytes(package)
            upload_protected_key(drive, root, candidate)
            retrieve_protected_key(drive, root, remote_key)
            require(remote_key.read_bytes() == package, "The downloaded recovery key package differs.")
            with decrypt(directory, pkcs8(remote_key.read_bytes(), password, encrypt=False),
                         subprocess.DEVNULL):
                pass
        if not staged_key.exists():
            with staged_key.open("xb") as file:
                file.write(package)
    print("Private Drive archive and encrypted key verified. Authenticated decryption to /dev/null passed.")
    print("Keep the passphrase in separate custody accessible without this Mac or Google Drive.")


@contextlib.contextmanager
def decrypt(directory, key, output):
    reader, writer = os.pipe()
    try:
        with subprocess.Popen(
            ["openssl", "cms", "-decrypt", "-binary", "-inform", "DER",
             "-in", str(directory / ARCHIVE), "-recip", str(directory / CERT),
             "-inkey", f"/dev/fd/{reader}", "-passin", "pass:"],
            pass_fds=(reader,), stdout=output, stderr=subprocess.DEVNULL,
        ) as process:
            os.close(reader)
            reader = None
            try:
                os.write(writer, key)
            finally:
                os.close(writer)
                writer = None
            try:
                yield process.stdout
            except BaseException:
                process.kill()
                raise
            require(process.wait() == 0, "Authenticated decryption failed.")
    finally:
        if reader is not None:
            os.close(reader)
        if writer is not None:
            os.close(writer)


def checksums(text):
    result = {}
    for line in text.splitlines():
        match = re.fullmatch(r"([0-9a-f]{64}) [ *](?:\./)?([\w./-]+)", line)
        require(match, "Invalid archive checksum entry.")
        checksum, name = match.groups()
        require(name not in result, "Duplicate archive checksum entry.")
        result[name] = checksum
    return result


def allowed_member(name):
    return (name in {*SQL_FILES, SUMS, "production-configuration.json", "database-fingerprints.json",
                     "content-receipt.json", "final-integrity-receipt.json",
                     "release-content-2026-11-25.json"}
            or re.fullmatch(r"migrations/[0-9]{14}_[a-zA-Z0-9_-]+\.sql", name))


def inspect_archive(directory, key, extract_to=None):
    actual = {}
    metadata = {}
    with decrypt(directory, key, subprocess.PIPE) as stream:
        with tarfile.open(fileobj=stream, mode="r|gz") as archive:
            for member in archive:
                name = member.name.removeprefix("./")
                if member.isdir() and name.rstrip("/") in {".", "", "migrations"}:
                    continue
                if member.isfile() and Path(name).name.startswith("._"):
                    continue  # macOS metadata in the verified legacy snapshot
                require(member.isfile() and allowed_member(name) and name not in actual,
                        "Archive contains an unexpected, repeated or unsafe member.")
                source = archive.extractfile(member)
                if name in {SUMS, "production-configuration.json"}:
                    require(member.size < 1024 * 1024, "Archive metadata is unexpectedly large.")
                    content = source.read()
                    metadata[name] = content
                    actual[name] = hashlib.sha256(content).hexdigest()
                    continue
                checksum = hashlib.sha256()
                with contextlib.ExitStack() as stack:
                    target = None
                    if extract_to and name in SQL_FILES:
                        target = stack.enter_context((extract_to / name).open("xb"))
                    while chunk := source.read(1024 * 1024):
                        checksum.update(chunk)
                        if target:
                            target.write(chunk)
                actual[name] = checksum.hexdigest()
        while stream.read(1024 * 1024):
            pass
    require(SUMS in metadata and set(SQL_FILES).issubset(actual)
            and "production-configuration.json" in metadata,
            "The archive is missing required Production recovery files.")
    actual.pop(SUMS)
    require(checksums(metadata[SUMS].decode()) == actual, "Internal archive file checksums differ.")
    config = json.loads(metadata["production-configuration.json"])
    require(config.get("projectRef") == REF, "The archive is for another project.")
    print("Authenticated decryption, internal checksums and Production archive identity passed.",
          flush=True)


def obtain(snapshot, args, directory):
    if args.local:
        local = outside_git(args.local)
        require(local.name == snapshot, "The local directory does not match the selected snapshot.")
        print("Using the selected local snapshot.", flush=True)
        return local
    with verified_drive() as drive:
        download(drive, snapshot, directory)
    return directory


def trusted_digest(args):
    if args.snapshot == INITIAL:
        require(not args.sha256 or args.sha256 == INITIAL_SHA,
                "The supplied SHA-256 differs from the verified pre-launch digest.")
        return INITIAL_SHA
    require(args.sha256, "Supply --sha256 from your trusted record outside Drive.")
    return args.sha256


@cache
def docker_endpoint():
    endpoint = run(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                   "local Docker target inspection", env=DOCKER_ENV).decode().strip()
    require(endpoint.startswith("unix://"), "Use a local Docker Engine on a Unix socket.")
    return endpoint


def docker(*args, **kwargs):
    return run(["docker", "--host", docker_endpoint(), *args], "Docker " + args[0],
               env=DOCKER_ENV, **kwargs)


def copy_tables(path):
    """Read table names and per-row hashes without retaining exported records."""
    tables = {}
    current = None
    with path.open("rb") as source:
        for line in source:
            if current is not None:
                if line.rstrip(b"\r\n") == b"\\.":
                    current = None
                else:
                    current.append(hashlib.sha256(line).digest())
                continue
            match = COPY.fullmatch(line)
            if match:
                schema, table, columns = (part.decode() for part in match.groups())
                relation = f"{schema}.{table}"
                require(relation not in tables, "Repeated COPY table in the dump.")
                current = []
                tables[relation] = (columns, current)
    require(current is None, "A COPY block is incomplete.")
    return tables


def coverage(directory):
    data = copy_tables(directory / "data.sql")
    ledger = copy_tables(directory / "ledger-data.sql")
    require(TABLES.issubset(data.keys() | ledger.keys()),
            "Export is missing required managed Auth, content, learner history or migration data.")
    require(data["auth.users"][1] and data["auth.identities"][1], "Expected Auth data is empty.")
    require(all(name.split(".", 1)[0] in {"auth", "private", "public"} for name in data),
            "The dump includes a new schema. Review its coverage and any separate Storage bytes.")
    return {**data, **ledger}


def export_production(work):
    cli = ROOT / "node_modules/.bin/supabase"
    ca_path = LOCAL / "supabase-prod-ca-2021.crt"
    require(ca_path.is_file(), "Install the Supabase database CA in the private backup directory (see the runbook).")
    ca = private_file(ca_path)
    password = run(["security", "find-generic-password", "-s", f"db.{REF}.supabase.co",
                    "-a", "postgres", "-w"], "Production database Keychain access").rstrip(b"\r\n")
    require(password and b"\n" not in password, "Invalid database credential format.")
    password = password.replace(b"\\", b"\\\\").replace(b":", b"\\:")
    pgpass = work.parent / "pgpass"
    pgpass.write_bytes(f"{HOST}:5432:postgres:{USER}:".encode() + password + b"\n")
    pg = (
        "run", "--rm", "--pull=never", "--network", "bridge", "-i",
        "--mount", f"type=bind,source={pgpass},target=/run/iip-pgpass,readonly",
        "--mount", f"type=bind,source={ca},target=/run/iip-supabase-ca.crt,readonly",
        "-e", "PGPASSFILE=/run/iip-pgpass", "-e", f"PGHOST={HOST}", "-e", f"PGUSER={USER}",
        "-e", "PGPORT=5432", "-e", "PGDATABASE=postgres", "-e", "PGSSLMODE=verify-full",
        "-e", "PGSSLROOTCERT=/run/iip-supabase-ca.crt", "-e", "PGCONNECT_TIMEOUT=15",
    )

    def psql(query):
        # Supavisor may ignore read-only options sent at connection startup.
        return docker(*pg, "--entrypoint", "psql", IMAGE,
                      "-XqAtw", "-v", "ON_ERROR_STOP=1",
                      "-c", "BEGIN READ ONLY", "-c", query, "-c", "COMMIT").decode().splitlines()

    identity = psql(
        "select current_database() || '|' || current_user || '|' || "
        "current_setting('transaction_read_only') || '|' || "
        "(current_setting('server_version_num')::int / 10000)::text"
    )
    require(identity == ["postgres|postgres|on|17"],
            "Production did not match the reviewed read-only PostgreSQL 17 identity.")
    migrations = sorted((ROOT / "supabase/migrations").glob("*.sql"))
    versions = [path.name.split("_", 1)[0] for path in migrations]
    ledger_query = "select version from supabase_migrations.schema_migrations order by version"
    require(versions and psql(ledger_query) == versions,
            "The committed migration set does not match the Production ledger.")
    print(f"Verified read-only TLS connection to Production {REF} and {len(versions)} migrations.",
          flush=True)

    recipes = {
        "roles.sql": ["--role-only"],
        "schema.sql": [],
        "auth-schema.sql": ["--schema", "auth"],
        "data.sql": ["--schema", "auth,private,public", "--data-only", "--use-copy"],
        "ledger-schema.sql": ["--schema", "supabase_migrations"],
        "ledger-data.sql": ["--schema", "supabase_migrations", "--data-only", "--use-copy"],
    }
    cli_env = {k: v for k, v in os.environ.items() if not k.startswith(("SUPABASE_", "PG"))}
    for name, flags in recipes.items():
        recipe = run(
            [str(cli), "db", "dump", "--db-url",
             "postgresql://postgres:placeholder@localhost:5432/postgres",
             "--dry-run", *flags],
            f"Supabase CLI {name} dry run", env=cli_env, cwd=work,
        )
        lines = recipe.splitlines()
        exports = [line.split(b"=", 1)[0] for line in lines if line.startswith(b"export ")]
        require(lines and lines[0] == b"#!/usr/bin/env bash" and set(exports) ==
                {b"export PGHOST", b"export PGPORT", b"export PGUSER",
                 b"export PGPASSWORD", b"export PGDATABASE"} and len(exports) == 5,
                "The Supabase CLI dump recipe changed. Review it before exporting Production.")
        script = b"\n".join(line for line in lines if not line.startswith(b"export ")) + b"\n"
        with (work / name).open("xb") as file:
            docker(*pg, "--entrypoint", "bash", IMAGE, "-s", input=script, stdout=file)
        require((work / name).stat().st_size > 0, f"Empty export for {name}.")
    trigger = psql(
        "select pg_get_triggerdef(oid) || ';' from pg_trigger "
        "where tgrelid = 'auth.users'::regclass and tgname = 'create_student_profile' "
        "and not tgisinternal and tgenabled in ('O', 'A')"
    )
    require(len(trigger) == 1 and "EXECUTE FUNCTION private.create_profile()" in trigger[0],
            "Production Auth profile trigger does not match the reviewed binding.")
    (work / "auth-profile-trigger.sql").write_text(trigger[0] + "\n")
    require(psql(ledger_query) == versions, "Production migration ledger changed during the export.")
    tables = coverage(work)
    require(len(tables["supabase_migrations.schema_migrations"][1]) == len(versions),
            "The dumped migration ledger is incomplete.")
    print(f"Verified {len(tables)} COPY relations, including Auth and learner history.", flush=True)
    (work / "migrations").mkdir()
    for path in migrations:
        shutil.copyfile(path, work / "migrations" / path.name)
    shutil.copyfile(ROOT / "docs/evidence/release-content-2026-11-25.json",
                    work / "release-content-2026-11-25.json")
    return {
        "projectRef": REF, "postgresRegion": "eu-central-1",
        "sourceRevision": run(["git", "rev-parse", "HEAD"], "source revision", cwd=ROOT).decode().strip(),
        "supabaseCli": run([str(cli), "--version"], "Supabase CLI version",
                           env=cli_env, cwd=work).decode().strip(),
        "postgresImage": IMAGE, "migrationCount": len(versions),
        "recoveryRunbook": "docs/production-release.md#google-drive-backup-and-recovery",
    }


def create_snapshot(work, snapshot):
    changes = run(["git", "status", "--porcelain", "--untracked-files=all", "--",
                   "supabase/migrations", "docs/evidence/release-content-2026-11-25.json"],
                  "source migration state", cwd=ROOT)
    require(not changes, "Use committed migration files and release evidence for the backup.")
    certificate = outside_git(LOCAL / INITIAL / CERT)
    initial = outside_git(LOCAL / INITIAL)
    require(certificate.parent == initial and digest(certificate) == CERT_SHA,
            "The Production recipient certificate differs from the verified original.")
    plaintext = work / "export"
    plaintext.mkdir(mode=0o700)
    metadata = export_production(plaintext) | {"snapshot": snapshot}
    (plaintext / "production-configuration.json").write_text(json.dumps(metadata, indent=2) + "\n")
    members = sorted(path for path in plaintext.rglob("*") if path.is_file())
    (plaintext / SUMS).write_text("".join(
        f"{digest(path)}  ./{path.relative_to(plaintext).as_posix()}\n" for path in members
    ))
    snapshot_dir = outside_git(LOCAL / snapshot)
    snapshot_dir.mkdir(mode=0o700, exist_ok=False)
    try:
        tarball = work / "export.tar.gz"
        with tarfile.open(tarball, "w:gz") as archive:
            for path in [*members, plaintext / SUMS]:
                archive.add(path, arcname=f"./{path.relative_to(plaintext)}", recursive=False)
        shutil.copyfile(certificate, snapshot_dir / CERT)
        encrypted = snapshot_dir / ARCHIVE
        run(["openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform", "DER",
             "-in", str(tarball), "-recip", str(snapshot_dir / CERT), "-out", str(encrypted)],
            "CMS encryption")
        run(["openssl", "cms", "-cmsout", "-inform", "DER", "-in", str(encrypted), "-noout"],
            "encrypted CMS format check")
        trusted = digest(encrypted)
        (snapshot_dir / SUMS).write_text(f"{trusted}  {ARCHIVE}\n")
        (snapshot_dir / "backup-metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
    except BaseException:
        print(f"An incomplete local snapshot was preserved at {snapshot_dir}.", file=sys.stderr)
        raise
    print(f"Local encrypted snapshot: {snapshot_dir}\nTrusted SHA-256: {trusted}", flush=True)
    return snapshot_dir, trusted


BOOTSTRAP = """
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE authenticator NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE supabase_admin NOLOGIN SUPERUSER;
CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;
CREATE ROLE dashboard_user NOLOGIN;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions;
"""
INTEGRITY = """
select
  exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.role = 'admin' and p.approval_status = 'approved'
      and u.email_confirmed_at is not null
  )
  and exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
              and tgname = 'create_student_profile' and tgenabled = 'O')
  and exists (select 1 from private.admin_transport_gate where enabled)
  and exists (select 1 from public.quiz_editions where visibility = 'published')
  and not exists (select 1 from public.profiles p left join auth.users u on u.id = p.id
                  where u.id is null)
  and not exists (select 1 from auth.identities i left join auth.users u on u.id = i.user_id
                  where u.id is null)
  and exists (select 1 from pg_constraint where conrelid = 'public.attempts'::regclass
              and contype = 'f' and convalidated
              and confrelid = 'public.edition_revisions'::regclass)
  and exists (select 1 from pg_constraint where conrelid = 'public.attempt_answers'::regclass
              and conname = 'attempt_answers_membership_fk' and convalidated
              and confrelid = 'private.revision_question_memberships'::regclass)
  and not exists (
    select 1 from public.attempt_answers a
    left join private.revision_question_memberships m
      on (a.revision_id, a.question_id) = (m.revision_id, m.question_id)
    where m.revision_id is null
  )
  and not exists (
    select 1 from public.attempts t
    left join public.edition_revisions v on (t.edition_id, t.revision_id) = (v.edition_id, v.id)
    left join public.profiles p on p.id = t.user_id
    where v.id is null or p.id is null
  )
  and not exists (select 1 from pg_constraint where not convalidated and contype = 'f'
                  and connamespace in ('public'::regnamespace, 'private'::regnamespace))
  and not exists (
    select 1
    from unnest(array['anon', 'authenticated']) as r(role_name)
    cross join unnest(array['public.revision_answer_keys', 'private.question_version_keys'])
      as t(table_name)
    where has_table_privilege(r.role_name, t.table_name, 'SELECT')
       or has_any_column_privilege(r.role_name, t.table_name, 'SELECT')
  );
"""


def detached_auth_schema(path):
    # The archived Auth schema includes this application trigger. Install it
    # after private.create_profile and the data, using the separate SQL artifact.
    pattern = rb'(?m)^CREATE (?:OR REPLACE )?TRIGGER "?create_student_profile"?[^\n]*;\r?\n'
    schema, count = re.subn(pattern, b"", path.read_bytes())
    require(count == 1, "The archived Auth schema has an unexpected profile trigger definition.")
    return schema


def restore_isolated(plaintext, tables):
    name = f"iip-restore-{secrets.token_hex(6)}"
    container = docker(
        "run", "--detach", "--pull=never", "--network", "none", "--name", name,
        "--user", "postgres", "--tmpfs", "/iip:rw,nosuid,nodev,size=2g,mode=1777",
        "--entrypoint", "bash", IMAGE, "-ec",
        'initdb -D /iip/data -A trust --locale=C --encoding=UTF8 >/dev/null; '
        'exec postgres -D /iip/data -k /iip -c listen_addresses= '
        '-c logging_collector=off -c log_min_messages=panic',
    ).decode().strip()
    try:
        require(re.fullmatch(r"[a-f0-9]{64}", container), "Unexpected disposable container ID.")
        mode = docker("inspect", "--format", "{{.HostConfig.NetworkMode}}",
                      container).decode().strip()
        require(mode == "none", "The disposable database is not network-isolated.")
        for _ in range(90):
            try:
                docker("exec", container, "pg_isready", "-h", "/iip", "-U", "postgres")
                break
            except BackupError:
                time.sleep(1)
        else:
            raise BackupError("The disposable PostgreSQL instance did not start.")

        def sql(statement, step, *, capture=False):
            try:
                return docker("exec", "-i", "-e", "PGOPTIONS=-c timezone=UTC", container,
                              "psql", "-XAtw", "-v", "ON_ERROR_STOP=1",
                              "-h", "/iip", "-U", "postgres", "-d", "postgres",
                              input=statement,
                              stdout=subprocess.PIPE if capture else subprocess.DEVNULL)
            except BackupError:
                raise BackupError(f"Isolated restore failed at {step}.") from None

        sql(BOOTSTRAP.encode(), "bootstrap")
        for filename in SQL_FILES:
            path = plaintext / filename
            statement = detached_auth_schema(path) if filename == "auth-schema.sql" else path.read_bytes()
            sql(statement, filename)
        for relation in sorted(TABLES):
            columns, row_hashes = tables[relation]
            statement = f"COPY (SELECT {columns} FROM {relation}) TO STDOUT;\n".encode()
            restored = sql(statement, f"checking {relation}", capture=True)
            actual = sorted(hashlib.sha256(line).digest() for line in restored.splitlines(keepends=True))
            require(actual == sorted(row_hashes), f"Restored row fingerprints differ for {relation}.")
        require(sql(INTEGRITY.encode(), "database integrity", capture=True) == b"t\n",
                "Restored database failed Auth, content, foreign-key or answer-key permission checks.")
        print(f"Isolated PostgreSQL restore passed {len(TABLES)} table comparisons and integrity checks.",
              flush=True)
    finally:
        docker("rm", "--force", container)


def backup(args):
    if args.protect_recovery_key:
        require(not (args.upload_existing or args.target or args.schema_fenced or args.sha256),
                "Run --protect-recovery-key on its own.")
        protect_recovery_key()
        return
    if args.upload_existing:
        require(args.target is None and not args.schema_fenced,
                "Choose either an existing snapshot or a fresh Production export.")
        args.snapshot = snapshot_name(args.upload_existing)
        trusted = trusted_digest(args)
        directory = outside_git(LOCAL / args.snapshot)
        require(directory.parent == LOCAL.resolve(), "Use a snapshot under the private backup directory.")
        upload(args.snapshot, directory, trusted)
        return
    require(args.target == REF and args.schema_fenced and not args.sha256,
            f"For a fresh backup, explicitly pass --target {REF} --schema-fenced.")
    check_protected_key(private_file(LOCAL / PROTECTED_KEY).read_bytes())
    with verified_drive():
        pass
    snapshot = datetime.now(timezone.utc).strftime("production-%Y%m%dT%H%M%SZ")
    outside_git(LOCAL).mkdir(mode=0o700, parents=True, exist_ok=True)
    require(LOCAL.stat().st_mode & 0o077 == 0, "The local backup directory must be owner-only.")
    with tempfile.TemporaryDirectory(prefix=".iip-export-", dir=LOCAL) as temp:
        directory, trusted = create_snapshot(Path(temp), snapshot)
    upload(snapshot, directory, trusted)
    print("Record the trusted SHA-256 outside Google Drive and verify decryption separately.")


def recovery(args):
    snapshot = snapshot_name(args.snapshot)
    trusted = trusted_digest(args)
    isolated = getattr(args, "isolated", False)
    if isolated:
        require(args.target == "isolated-docker",
                "Explicitly supply --isolated --target isolated-docker.")
    elif getattr(args, "target", None):
        require(args.target == "isolated-docker", "Only the isolated-docker recovery target is supported.")
    if args.operation == "restore-production":
        print(f"Snapshot {snapshot} from Production {REF}. Target: local network-disabled PostgreSQL. "
              "Hosted restore and Auth login require a separate recovery decision.", flush=True)
    with tempfile.TemporaryDirectory(prefix="iip-recovery-") as temp:
        work = Path(temp)
        directory = obtain(snapshot, args, work)
        verify_digest(directory, trusted)
        if args.protected_key:
            package = directory / PROTECTED_KEY
            require(package.is_file(), "The backup folder does not contain its encrypted recovery key.")
            key = pkcs8(package.read_bytes(), prompt_passphrase(), encrypt=False)
        else:
            key = private_key_bytes(private_file(args.key).read_bytes()) if args.key else keychain_key()
        if args.operation == "verify-backup":
            with decrypt(directory, key, subprocess.DEVNULL):
                pass
            print("Authenticated decryption to /dev/null passed.")
        else:
            plaintext = None
            if isolated:
                plaintext = work / "isolated-import"
                plaintext.mkdir(mode=0o700)
            inspect_archive(directory, key, plaintext)
            if isolated:
                restore_isolated(plaintext, coverage(plaintext))
            else:
                print("Dry run passed. No database was started or modified.")
        if args.keychain:
            print("The local Keychain supplied the key. Independent key custody remains an owner check.")
        elif args.protected_key:
            print("The encrypted recovery key worked. Keep its passphrase independently accessible.")
        else:
            print("The supplied private PEM worked. Confirm access to its separate source without this Mac.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="operation", required=True)
    backups = subparsers.add_parser("backup-production")
    backups.add_argument("--upload-existing", metavar="SNAPSHOT",
                         help="Upload or verify an existing encrypted local snapshot.")
    backups.add_argument("--sha256", help="Trusted digest for retrying a fresh snapshot upload.")
    backups.add_argument("--protect-recovery-key", action="store_true",
                         help="Encrypt the existing recovery key and verify its private Drive copy.")
    backups.add_argument("--target", metavar="SUPABASE_PROJECT_REF")
    backups.add_argument("--schema-fenced", action="store_true",
                         help="Confirm schema changes are fenced during this read-only export.")
    for operation in ("verify-backup", "restore-production"):
        command = subparsers.add_parser(operation)
        command.add_argument("snapshot")
        command.add_argument("--sha256", help="Trusted digest from outside Drive. Pinned for the first backup.")
        key = command.add_mutually_exclusive_group(required=True)
        key.add_argument("--key", type=Path, help="Private PEM from a protected local file.")
        key.add_argument("--protected-key", action="store_true",
                         help="Unlock the encrypted key alongside the archive using a hidden prompt.")
        key.add_argument("--keychain", action="store_true", help="Use this Mac's existing recovery Keychain item.")
        command.set_defaults(local=None)
        if operation == "restore-production":
            command.add_argument("--local", type=Path, help="Inspect or restore from an existing local snapshot.")
            command.add_argument("--isolated", action="store_true",
                                 help="Perform the otherwise read-only operation in a disposable local clone.")
            command.add_argument("--target", choices=["isolated-docker"])
    args = parser.parse_args()
    try:
        if args.operation == "backup-production":
            backup(args)
        else:
            recovery(args)
    except BackupError as error:
        print(f"Production backup error: {error}", file=sys.stderr)
        return 1
    except (OSError, EOFError, ValueError, tarfile.TarError, configparser.Error) as error:
        print(f"Production backup failed while accessing or validating a required file ({type(error).__name__}).",
              file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Production backup operation cancelled.", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
