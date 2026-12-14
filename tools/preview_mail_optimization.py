#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Serve a production WebUI build with LOCAL SYNTHETIC data and normal fake OAuth.

No proxy, real credentials, browser-state injection, DNS lookup or production API
is used. Only binds 127.0.0.1. Fixtures live in tools and are not imported by Vite.
"""
import argparse
import base64
from datetime import datetime, timezone
import hashlib
import html
import json
import mimetypes
import re
from pathlib import Path
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

CAP = "urn:stalwart:jmap"
PERMISSIONS = ["impersonate", "sysAccountQuery", "sysAccountGet", "sysSecurityUpdate",
               "sysBrandingUpdate", "jmapEmailQuery", "jmapEmailGet"]
SCHEMA = dict(objects={}, schemas={}, fields={}, forms={}, lists={}, enums={}, layouts=[
    dict(name="Management", icon="monitor", items=[]),
    dict(name="Settings", icon="settings", items=[]),
])
BRAND = dict(displayName="Bricify Mail · Synthetic preview", logo=None, logoDark=None,
             icon=None, style=None, footerText="LOCAL SYNTHETIC FIXTURE — no production mail or settings", cookieNotice=None)
CONFIG = dict(historyDays=90, auditDays=365, archiveDays=365, archiveEnabled=True, alertRules=[])


def page(items, query, now):
    index = max(0, int(query.get("page", ["0"])[0]))
    limit = min(100, max(1, int(query.get("limit", ["50"])[0])))
    return dict(items=items[index * limit:(index + 1) * limit], total=len(items), page=index,
                limit=limit, coverageStart=now - 30 * 86400, truncated=False,
                collectionWarnings=["LOCAL SYNTHETIC FIXTURE — not production observations."])


def messages(now):
    rows = []
    for index, state in enumerate(["partial", "transportAccepted", "accepted"]):
        qid = f"preview-queue-{index + 1}"
        address = "reader@example.test" if index != 1 else "external@example.net"
        recipients = [dict(address=address, status="transportAccepted" if index < 2 else "accepted",
                           lastEventAt=now - 600 - index * 600, role="to" if index < 2 else "unknown",
                           route="local" if index == 0 else "remote" if index == 1 else "unknown",
                           routeHost="local" if index == 0 else "relay.example.test" if index == 1 else None,
                           routeSource="SYNTHETIC explicit transport outcome" if index < 2 else "SYNTHETIC legacy record; route not retained" )]
        if index == 0:
            recipients.extend([
                dict(address="copy@example.net", status="deferred", lastEventAt=now - 600, role="cc", route="remote", routeHost="relay.example.test", routeSource="SYNTHETIC explicit recipient outcome"),
                dict(address="envelope@example.net", status="accepted", lastEventAt=now - 900, role="envelope", route="unknown", routeHost=None, routeSource="SYNTHETIC envelope-only recipient; no route outcome"),
            ])
        row = dict(id=qid, queueId=qid, createdAt=now - 900 - index * 600,
                   lastEventAt=now - 600 - index * 600, **{"from": "sender@example.test"},
                   to=[r["address"] for r in recipients], subject=["Synthetic mixed local / Cc / envelope outcomes", "Synthetic relay accepted — final delivery unknown", "Synthetic legacy message — explicit recipient evidence unavailable"][index],
                   spanId=str(800000000000000001 + index) if index < 2 else None,
                   messageId=f"synthetic-preview-{index + 1}@example.test" if index < 2 else None,
                   metadataCaptured=index < 2, direction="outbound", status=state, recipients=recipients,
                   eventCount=0, archiveId=f"preview-archive-{index + 1}")
        trace = events(row)
        row["eventCount"] = len(trace)
        row["lastEventAt"] = trace[-1]["createdAt"]
        rows.append(row)
    return rows


def events(message):
    acceptance = dict(status="accepted", event="queue.authenticated-message-queued", details="SYNTHETIC queue acceptance", to=message["to"], recipientScope="envelope", durability="transactional")
    connection = dict(status="info", event="delivery.connect", details="SYNTHETIC TLS connection to relay.example.test:465; no network request", to=message["to"], recipientScope="envelope", transportHost="relay.example.test")
    records = [acceptance, connection]
    if message["status"] == "partial":
        records.extend([
            dict(status="transportAccepted", event="delivery.dsn-success", details="SYNTHETIC local transport acceptance", to=[message["to"][0]], recipientScope="event", transportHost="local"),
            dict(status="failed", event="delivery.rcpt-to-failed", details="SYNTHETIC remote attempt failed before retry; not a final failure", to=[message["to"][1]], recipientScope="event", transportHost="relay.example.test"),
            dict(status="deferred", event="delivery.dsn-temp-fail", details="SYNTHETIC recipient deferred; retry remains scheduled", to=[message["to"][1]], recipientScope="event", transportHost="relay.example.test"),
        ])
    elif message["status"] == "transportAccepted":
        records.extend([
            dict(status="transportAccepted", event="delivery.delivered", details="SYNTHETIC 250 relay acceptance; not final mailbox delivery", to=message["to"], recipientScope="event", transportHost="relay.example.test"),
            dict(status="transportAccepted", event="delivery.dsn-success", details="SYNTHETIC recipient transport acknowledgement", to=message["to"], recipientScope="event", transportHost="relay.example.test"),
        ])
    records.append(dict(status="info", event="queue.rescheduled", details="SYNTHETIC queue bookkeeping; does not override recipient outcomes", to=message["to"], recipientScope="envelope"))
    return [dict(id=f"{message['queueId']}-{index}", createdAt=message["createdAt"] + index * 60,
                 queueId=message["queueId"], spanId=message.get("spanId"), messageId=message.get("messageId"),
                 **{"from": message["from"]}, subject=message["subject"], direction="outbound", remoteIp="192.0.2.25", **record)
            for index, record in enumerate(records)]


def runtime_health(now):
    tls = dict(checkedAt=now, status="warning", truncated=False,
               scope="SYNTHETIC internal listener metadata only — no real certificate, TLS handshake, public proxy or CA validation.",
               certificates=[
                   dict(fingerprint="00" * 32, subject="CN=synthetic.example.test", issuer="CN=Synthetic fixture issuer", notBefore=now - 86400 * 30, notAfter=now + 86400 * 45, daysRemaining=45, hostnames=["synthetic.example.test"], subjectAlternativeNames=["synthetic.example.test"], status="pass", selfSigned=False, details="SYNTHETIC example of currently valid internal leaf dates; no public endpoint test."),
                   dict(fingerprint="11" * 32, subject="CN=Synthetic internal fallback", issuer="CN=Synthetic internal fallback", notBefore=now - 86400, notAfter=now + 86400 * 7, daysRemaining=7, hostnames=["*"], subjectAlternativeNames=["localhost"], status="warning", selfSigned=True, details="SYNTHETIC self-signed fallback. This is not evidence of a public HTTPS failure."),
               ])
    routing = dict(checkedAt=now, status="unknown", conditions=2, defaultTarget="Synthetic relay", truncated=False,
                   scope="SYNTHETIC live-core layout example. No actual policy, recipient evaluation, relay authentication or network operation was performed; credentials are not present.",
                   branches=[dict(order=1, target="local", status="pass", details="SYNTHETIC literal built-in local target."), dict(order=2, target=None, status="unknown", details="SYNTHETIC dynamic target; not evaluated."), dict(order=0, target="Synthetic relay", status="pass", details="SYNTHETIC ELSE target resolves to the example runtime map.")],
                   routes=[dict(name="local", type="local", status="pass", details="SYNTHETIC local transport."), dict(name="Synthetic relay", type="relay", host="relay.example.test", port=465, implicitTls=True, certificateValidation=True, authenticationConfigured=True, status="pass", details="SYNTHETIC loaded relay settings. No credentials exist in this fixture and authentication was not tested.")])
    return tls, routing


def alert_rows(now):
    rows = []
    examples = [("queueBacklog", "active", 3, 2, 3), ("securityFailures", "acknowledged", 7, 5, 7), ("storageErrors", "resolved", 7, 5, 0)]
    for index, (kind, status, initial, threshold, current) in enumerate(examples):
        created = now - 600 - index * 60
        live = kind == "queueBacklog"
        rule = dict(id=f"synthetic-rule-{index}", name=f"Synthetic {kind}", kind=kind, enabled=True, threshold=threshold, windowMinutes=15, cooldownMinutes=30)
        trigger = dict(at=created, value=initial, threshold=threshold, windowMinutes=15, after=created if live else created - 900, before=created + 1, rule=rule, measurement="live" if live else "events", triggered=True, truncated=False)
        latest = dict(at=now, value=current, threshold=threshold, windowMinutes=15, after=now if live else now - 900, before=now + 1, rule=rule, measurement=trigger["measurement"], triggered=status != "resolved", truncated=False)
        rows.append(dict(id=f"synthetic-alert-{index}", createdAt=created, name=rule["name"], kind=kind, status=status, value=current, threshold=threshold, lastEvaluatedAt=now, ruleId=rule["id"], trigger=trigger, latestEvaluation=latest, acknowledgedAt=created + 30 if status == "acknowledged" else None, resolvedAt=now - 30 if status == "resolved" else None, resolutionReason="conditionCleared" if status == "resolved" else None, details="LOCAL SYNTHETIC trigger / acknowledgement / recovery example — not production evidence."))
    return rows


def fixture_timestamp(value):
    try:
        return int(value)
    except ValueError:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return int((parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)).timestamp())


def failure_category(row):
    if row.get("status") not in ("failed", "rejected"):
        return None
    event = row.get("event", "")
    if event.startswith("delivery.") and row.get("queueId"):
        return "deliveryFailure"
    if event.startswith("store."):
        return "storageFailure"
    if event.startswith(("auth.", "security.", "smtp.auth-")) or event in ("smtp.relay-not-allowed", "smtp.missing-auth-directory", "smtp.auth-not-allowed"):
        return "securityFailure"
    if row.get("direction") == "inbound" and event.startswith("smtp."):
        return "inboundRejection"
    return "otherFailure"


def diagnostic_events(now):
    rows = []
    for kind, name, age, count, direction in [("security", "auth.failed", 700, 7, "system"), ("storage", "store.data-corruption", 1000, 7, "system"), ("inbound", "smtp.mail-from-not-allowed", 500, 1, "inbound")]:
        for index in range(count):
            rows.append(dict(id=f"synthetic-{kind}-{index}", createdAt=now-age-index, event=name, status="rejected" if kind != "storage" else "failed", direction=direction, details=f"LOCAL SYNTHETIC {kind} event; not production evidence", to=[]))
    return rows


def filtered(rows, query):
    result = rows
    if query.get("after"):
        result = [r for r in result if r.get("createdAt", 0) >= fixture_timestamp(query["after"][0])]
    if query.get("before"):
        result = [r for r in result if r.get("createdAt", 0) < fixture_timestamp(query["before"][0])]
    if query.get("category"):
        category = query["category"][0]
        result = [r for r in result if (failure_category(r) not in (None, "deliveryFailure") if category == "nonDeliveryFailure" else failure_category(r) == category)]
    for key in ["direction", "status", "queueId", "spanId", "messageId"]:
        if query.get(key):
            result = [r for r in result if r.get(key) == query[key][0]]
    for key, property_name in [("from", "from"), ("to", "to"), ("text", None)]:
        if query.get(key):
            value = query[key][0].lower()
            result = [r for r in result if value in str(r.get(property_name, "") if property_name else json.dumps(r)).lower()]
    return result


class PreviewHandler(BaseHTTPRequestHandler):
    server_version = "BricifySyntheticPreview/1"

    def log_message(self, format_, *args):
        # Never print Authorization, query strings, OAuth code/verifier or request bodies.
        print(f"{self.command} {urlsplit(self.path).path} {args[1] if len(args) > 1 else ''}")

    @property
    def origin(self):
        return f"http://127.0.0.1:{self.server.server_port}"

    def respond(self, data, status=200, content_type="application/json", headers=None):
        body = json.dumps(data).encode() if content_type == "application/json" else data
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def valid_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def authorized(self):
        return self.headers.get("Authorization") == f"Bearer {self.server.fixture_token}"

    def do_GET(self):
        if not self.valid_host():
            return self.respond(dict(error="Use the printed 127.0.0.1 URL"), 400)
        parsed = urlsplit(self.path)
        path, query = parsed.path, parse_qs(parsed.query)
        now = int(time.time())
        if path == "/branding":
            return self.respond(BRAND)
        if path.startswith("/api/discover/"):
            return self.respond(dict(authorization_endpoint=self.origin + "/mock/authorize",
                                     token_endpoint=self.origin + "/mock/token", scopes_supported=["openid"],
                                     client_id_metadata_document_supported=True))
        if path == "/mock/authorize":
            redirect = query.get("redirect_uri", [""])[0]
            if redirect != self.origin + "/oauth/callback" or not query.get("state") or not query.get("code_challenge"):
                return self.respond(dict(error="Only this local preview callback is allowed"), 400)
            code = secrets.token_urlsafe(24)
            self.server.fixture_codes[code] = query["code_challenge"][0]
            destination = redirect + "?" + urlencode(dict(code=code, state=query["state"][0]))
            # Visible consent describes the synthetic session; no real credential is entered.
            body = f'''<!doctype html><meta charset="utf-8"><title>Local synthetic preview</title>
            <main style="font:16px system-ui;max-width:38rem;margin:10vh auto;padding:2rem">
            <h1>Local synthetic mail workspace</h1><p>No production server, account, mail or DNS is used.</p>
            <p>This opens the unchanged production UI with synthetic operations responses. Settings are read-only.</p>
            <p><a href="{html.escape(destination, quote=True)}">Open synthetic workspace</a></p></main>'''.encode()
            return self.respond(body, content_type="text/html; charset=utf-8")
        if path.startswith(("/api/", "/jmap/")) and not self.authorized():
            return self.respond(dict(error="A local fixture session is required"), 401)
        if path == "/jmap/session":
            return self.respond(dict(accounts={"preview": dict(name="Synthetic operator", isPersonal=True, accountCapabilities={CAP: {}})},
                                     primaryAccounts={"urn:ietf:params:jmap:core": "preview"}, apiUrl="/jmap",
                                     capabilities={"urn:ietf:params:jmap:core": dict(maxObjectsInGet=500, maxObjectsInSet=500), CAP: {}}))
        if path == "/api/schema":
            return self.respond(SCHEMA)
        if path == "/api/account":
            return self.respond(dict(permissions=PERMISSIONS, edition="community", locale="en"))
        if path == "/api/operations/dashboard":
            after = fixture_timestamp(query.get("after", [str(now - 86400)])[0])
            before = fixture_timestamp(query.get("before", [str(now)])[0])
            hours = query.get("bucket", ["hour"])[0] == "hour"
            step = 3600 if hours else 86400
            count = min(31, max(1, (before - after + step - 1) // step))
            points = [dict(timestamp=after + i * step, date=time.strftime("%Y-%m-%d", time.gmtime(after + i * step)), received=18 + (i * 7) % 31, sent=10 + (i * 11) % 23, failed=1 if i == min(4, count - 1) else 0) for i in range(count)]
            return self.respond(dict(coverageStart=now - 30 * 86400, received=sum(p["received"] for p in points), sent=sum(p["sent"] for p in points), failed=1, failedMessages=1, failureEvents=1, securityRejectedEvents=15, inboundRejectedEvents=1, securityFailureEvents=7, storageFailureEvents=7, otherRejectedEvents=0,
                                     pending=3, archived=982, alerts=1, unresolvedAlerts=2, oldestPendingAge=940,
                                     serverMemory=274 * 1024**2, diskAvailableBytes=38 * 1024**3, diskTotalBytes=80 * 1024**3, diskUsedBytes=42 * 1024**3, diskUsedPercent=52.5,
                                     collector=dict(updatedAt=now, status="ok"), series=points, recentFailures=[row for row in events(messages(now)[0]) if row["status"] in ("failed", "rejected")],
                                     window=dict(after=after, before=before, timezoneOffset=int(query.get("timezoneOffset", ["0"])[0]), bucket="hour" if hours else "day"),
                                     truncated=False, collectionWarnings=["LOCAL SYNTHETIC FIXTURE — no production data."]))
        if path == "/api/operations/domain-health":
            checks = [dict(type=kind, name=name, status=status, expected=expected, observed=observed, details=details) for kind, name, status, expected, observed, details in [
                ("dkim", "preview._domainkey.example.test", "pass", ["Synthetic public key"], ["Synthetic public key"], "Synthetic matching key example; no DNS request made."),
                ("spf", "example.test", "warning", [], ["v=spf1 include:relay.example.test ~all"], "Synthetic policy example for layout review."),
                ("dmarc", "_dmarc.example.test", "warning", [], ["v=DMARC1; p=none"], "Synthetic observation-only policy; no real DNS request made."),
            ]]
            tls, routing = runtime_health(now)
            return self.respond(dict(checkedAt=now, domains=[dict(domain="example.test", checkedAt=now, checks=checks)], truncated=False, scope="SYNTHETIC local fixture — not production observations", tls=tls, routing=routing))
        rows = messages(now)
        if path == "/api/operations/messages":
            return self.respond(page(filtered(rows, query), query, now))
        if path.startswith("/api/operations/messages/"):
            row = next((r for r in rows if r["queueId"] == path.rsplit("/", 1)[-1]), None)
            if not row:
                return self.respond(dict(error="Synthetic message not found"), 404)
            return self.respond(dict(message=row, recipients=row["recipients"], events=events(row), archiveId=row["archiveId"], truncated=False, coverageStart=now - 30 * 86400, collectionWarnings=[]))
        if path == "/api/operations/config":
            return self.respond(CONFIG)
        if path == "/api/operations/branding":
            return self.respond(dict(displayName=BRAND["displayName"], logo=None, logoDark=None, icon=None, accentColor="#2563eb", accentColorDark="#60a5fa", colorScheme="auto", footerText=BRAND["footerText"], cookieNotice=""))
        if path == "/api/operations/archive":
            copies = [dict(id=f"preview-archive-{index + 1}", createdAt=now - 900 - index * 60, queueId=f"preview-queue-{index + 1}", subject=f"Synthetic archive message {index + 1}", **{"from": "sender@example.test"}, to=["reader@example.test"], status="archived", direction="outbound", size=1498, expiresAt=now + 86400 * 365) for index in range(55)]
            return self.respond(page(filtered(copies, query), query, now))
        attachment_match = re.fullmatch(r"/api/operations/archive/preview-archive-(\d+)/attachments/(\d+)/download", path)
        if attachment_match:
            if not 1 <= int(attachment_match[1]) <= 55 or attachment_match[2] != "2":
                return self.respond(dict(error="Synthetic attachment not found"), 404)
            return self.respond(b"LOCAL SYNTHETIC retained attachment.\n", content_type="application/octet-stream", headers={"Content-Disposition": "attachment; filename=sample-report.txt"})
        if re.fullmatch(r"/api/operations/archive/preview-archive-\d+/download", path):
            return self.respond(b"From: sender@example.test\r\nTo: reader@example.test\r\nSubject: Synthetic archived message\r\n\r\nLOCAL SYNTHETIC fixture message.\r\n", content_type="message/rfc822", headers={"Content-Disposition": "attachment; filename=synthetic.eml"})
        if path.startswith("/api/operations/archive/"):
            archive_id = path.rsplit("/", 1)[-1]
            return self.respond(dict(record=dict(id=archive_id, createdAt=now - 900, status="archived", queueId="preview-queue-1", direction="outbound"),
                                     subject="Synthetic archived mail", **{"from": "sender@example.test"}, to="reader@example.test", cc="copy@example.test", messageId="preview-message@example.test", date="Synthetic date",
                                     text="This is synthetic preview content. No production mailbox was read.", attachments=[dict(partId="2", downloadable=True, name="sample-report.txt", contentType="text/plain", size=180)],
                                     headers=[dict(name="Message-ID", value="<preview-message@example.test>")], authenticationResults=["Synthetic declaration only; not real validation"], textTruncated=False, parseError=False))
        if path in ["/api/operations/events", "/api/operations/inbound", "/api/operations/outbound"]:
            all_events = [e for row in rows for e in events(row)] if path.endswith(("events", "outbound")) else []
            if path.endswith("events"):
                all_events.extend(diagnostic_events(now))
            return self.respond(page(filtered(all_events, query), query, now))
        if path == "/api/operations/alerts":
            return self.respond(page(filtered(alert_rows(now), query), query, now))
        if path == "/api/operations/audit":
            return self.respond(page([dict(id="preview-audit", createdAt=now - 100, action="operations.archive.attachment.export", actor=1, actorName="Synthetic operator", target="preview-archive-1/attachments/2", outcome="access", remoteIp="127.0.0.1")], query, now))
        if path.startswith(("/api/", "/jmap/")):
            return self.respond(dict(error="Not implemented by this read-only synthetic fixture"), 404)
        candidate = (self.server.dist / path.lstrip("/")).resolve()
        if not candidate.is_relative_to(self.server.dist):
            return self.respond(dict(error="Invalid static path"), 400)
        if not candidate.is_file():
            candidate = self.server.dist / "index.html"
        return self.respond(candidate.read_bytes(), content_type=mimetypes.guess_type(candidate.name)[0] or "application/octet-stream")

    def do_POST(self):
        if not self.valid_host():
            return self.respond(dict(error="Invalid host"), 400)
        if urlsplit(self.path).path != "/mock/token":
            return self.respond(dict(error="Synthetic preview is read-only; writes and real message sending are disabled"), 405)
        size = int(self.headers.get("Content-Length", "0"))
        if size > 8192:
            return self.respond(dict(error="Request too large"), 413)
        form = parse_qs(self.rfile.read(size).decode())
        challenge = self.server.fixture_codes.pop(form.get("code", [""])[0], None)
        verifier = form.get("code_verifier", [""])[0]
        actual = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        if not challenge or actual != challenge:
            return self.respond(dict(error="invalid_grant"), 400)
        return self.respond(dict(access_token=self.server.fixture_token, token_type="Bearer", expires_in=86400))

    def do_PUT(self):
        return self.respond(dict(error="Synthetic preview is read-only"), 405)

    do_DELETE = do_PUT


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    parser.add_argument("--port", type=int, default=4179)
    args = parser.parse_args()
    dist = args.dist.resolve()
    if not (dist / "index.html").is_file():
        parser.error("Build the UI first with npm run build (no VITE_API_BASE_URL or VITE_ACCESS_TOKEN overrides).")
    server = ThreadingHTTPServer(("127.0.0.1", args.port), PreviewHandler)
    server.dist, server.fixture_codes, server.fixture_token = dist, {}, secrets.token_urlsafe(32)
    print(f"SYNTHETIC LOCAL PREVIEW: http://127.0.0.1:{server.server_port}/")
    print("Sign in with any synthetic username (e.g. operator@example.test), then choose Open synthetic workspace.")
    print("This server never contacts production, sends real mail or accepts configuration changes. Ctrl-C stops it.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
