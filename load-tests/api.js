import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "30s", target: 20 },
    { duration: "1m", target: 50 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<1500"],
  },
};

const BASE = __ENV.BASE_URL || "http://localhost:5000";
const MODEL = __ENV.MODEL_URL || "http://localhost:8000";
const jsonHeaders = { headers: { "Content-Type": "application/json" } };

export default function () {
  const health = http.get(`${BASE}/health`);
  check(health, { "api health 200": (res) => res.status === 200 });

  const ingest = http.post(
    `${BASE}/api/load/events`,
    JSON.stringify({ source: "k6", vu: __VU, iter: __ITER }),
    jsonHeaders
  );
  check(ingest, { "kafka ingest 202": (res) => res.status === 202 });

  const therapy = http.post(
    `${BASE}/api/ai/therapy`,
    JSON.stringify({ message: "I feel anxious about an exam" }),
    jsonHeaders
  );
  check(therapy, { "therapy 200": (res) => res.status === 200 });

  const predict = http.post(
    `${MODEL}/predict`,
    JSON.stringify({ text: "I feel anxious about an exam" }),
    jsonHeaders
  );
  check(predict, { "emotion predict 200": (res) => res.status === 200 });

  sleep(1);
}
