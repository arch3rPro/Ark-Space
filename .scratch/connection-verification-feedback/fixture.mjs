// Focused setup-only transport fixture. The imported guard denies all real network I/O.
import "../../scripts/setup-pty-fetch-fixture.mjs";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import http from "node:http";
const guardedRequest = http.request;
http.request = (url, options, callback) => {
  const target = new URL(url);
  if (target.origin !== "http://127.0.0.1:9" || !["/api/v1/health", "/api/v1/tools"].includes(target.pathname)
    || options.headers.Authorization !== "Bearer synthetic-pty?credential-only") return guardedRequest(url, options, callback);
  const request = new EventEmitter();
  request.destroy = () => { request.emit("close"); return request; };
  request.end = () => {
    appendFileSync(process.env.ARKS_SETUP_FIXTURE_TRACE, target.pathname + "\n");
    queueMicrotask(() => {
      const response = new PassThrough();
      response.statusCode = target.pathname.endsWith("tools") && process.env.ARKS_FEEDBACK_FIXTURE === "failure" ? 401 : 200;
      response.headers = { "content-type": "application/json" };
      response.complete = true;
      callback(response);
      response.on("end", () => request.emit("close"));
      response.end(JSON.stringify(target.pathname.endsWith("health") ? { status: "ok" } : { data: [] }));
    });
  };
  return request;
};
syncBuiltinESMExports();
