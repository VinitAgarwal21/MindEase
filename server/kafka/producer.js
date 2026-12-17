import { kafka, kafkaEnabled } from "./client.js";
import { ALL_TOPICS } from "./topics.js";

const producer = kafka.producer({
  allowAutoTopicCreation: true,
  idempotent: false,
});

let connected = false;
let connecting = null;

const publishStats = {
  sent: 0,
  failed: 0,
  byTopic: {},
};

export function getProducerStats() {
  return { connected, ...publishStats };
}

async function ensureTopics() {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true,
      topics: ALL_TOPICS.map((topic) => ({
        topic,
        numPartitions: Number(process.env.KAFKA_PARTITIONS || 3),
        replicationFactor: 1,
      })),
    });
  } finally {
    await admin.disconnect();
  }
}

export async function connectProducer() {
  if (!kafkaEnabled) {
    console.log("Kafka producer disabled (KAFKA_ENABLED=false)");
    return false;
  }
  if (connected) return true;
  if (connecting) return connecting;

  connecting = (async () => {
    const attempts = Number(process.env.KAFKA_CONNECT_RETRIES || 12);
    for (let i = 1; i <= attempts; i += 1) {
      try {
        await ensureTopics();
        await producer.connect();
        connected = true;
        console.log("Kafka producer connected");
        return true;
      } catch (err) {
        console.warn(`Kafka producer connect attempt ${i}/${attempts} failed: ${err.message}`);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    console.error("Kafka producer could not connect; events will be dropped");
    return false;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

export function isKafkaReady() {
  return connected;
}

export async function publish(topic, payload, key) {
  if (!kafkaEnabled) return false;
  if (!connected) {
    await connectProducer();
  }
  if (!connected) return false;

  try {
    await producer.send({
      topic,
      messages: [
        {
          key: key || payload?.id || payload?._id || undefined,
          value: JSON.stringify({
            ...payload,
            emittedAt: new Date().toISOString(),
          }),
        },
      ],
    });
    publishStats.sent += 1;
    publishStats.byTopic[topic] = (publishStats.byTopic[topic] || 0) + 1;
    return true;
  } catch (err) {
    publishStats.failed += 1;
    console.error(`Kafka publish failed [${topic}]:`, err.message);
    return false;
  }
}

export async function disconnectProducer() {
  if (!connected) return;
  await producer.disconnect();
  connected = false;
}
