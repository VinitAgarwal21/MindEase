import { Kafka, logLevel } from "kafkajs";

const brokers = (process.env.KAFKA_BROKERS || "localhost:9094")
  .split(",")
  .map((broker) => broker.trim())
  .filter(Boolean);

export const kafkaEnabled = process.env.KAFKA_ENABLED !== "false";

export const kafka = new Kafka({
  clientId: process.env.KAFKA_CLIENT_ID || "mindease-server",
  brokers,
  connectionTimeout: 8000,
  requestTimeout: 15000,
  logLevel: logLevel.ERROR,
  retry: {
    initialRetryTime: 300,
    retries: 10,
  },
});

export function getBrokers() {
  return brokers;
}
