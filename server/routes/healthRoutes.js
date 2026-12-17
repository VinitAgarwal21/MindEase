import express from "express";
import mongoose from "mongoose";
import { publish, isKafkaReady, getProducerStats } from "../kafka/producer.js";
import { TOPICS } from "../kafka/topics.js";

const router = express.Router();

router.get("/health", (req, res) => {
  const mongoState = mongoose.connection.readyState;
  const mongoOk = mongoState === 1;
  const kafkaOk = isKafkaReady();
  const ready = mongoOk && (process.env.KAFKA_ENABLED === "false" || kafkaOk);

  res.status(ready ? 200 : 503).json({
    service: "mindease-api",
    status: ready ? "ok" : "degraded",
    mongo: mongoOk ? "up" : "down",
    kafka: kafkaOk ? "up" : "down",
    loadTestMode: process.env.LOAD_TEST_MODE === "true",
    uptime: process.uptime(),
  });
});

router.get("/ready", (req, res) => {
  const ready = mongoose.connection.readyState === 1 && isKafkaReady();
  res.status(ready ? 200 : 503).json({ ready });
});

router.get("/api/load/metrics", (req, res) => {
  res.json({ kafka: getProducerStats() });
});

router.post("/api/load/events", async (req, res) => {
  if (process.env.LOAD_TEST_MODE !== "true") {
    const key = req.header("x-load-test-key");
    if (!key || key !== process.env.LOAD_TEST_KEY) {
      return res.status(403).json({ error: "Load ingest disabled" });
    }
  }

  const accepted = await publish(TOPICS.LOAD, {
    source: req.body?.source || "http",
    payload: req.body || {},
  });

  return res.status(accepted ? 202 : 503).json({
    accepted,
    topic: TOPICS.LOAD,
  });
});

export default router;
