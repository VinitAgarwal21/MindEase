import { Journal } from "../models/Journal.js";
import { kafka, kafkaEnabled } from "./client.js";
import { TOPICS } from "./topics.js";

const stats = {
  journals: 0,
  appointments: 0,
  chat: 0,
  therapy: 0,
  emotionResults: 0,
  load: 0,
};

export function getKafkaStats() {
  return { ...stats };
}

async function handleMessage(topic, value) {
  let payload = {};
  try {
    payload = JSON.parse(value);
  } catch {
    payload = { raw: value };
  }

  switch (topic) {
    case TOPICS.EMOTION_RESULTS: {
      stats.emotionResults += 1;
      if (payload.journalId && Array.isArray(payload.emotions)) {
        await Journal.findByIdAndUpdate(payload.journalId, {
          $addToSet: { emotions: { $each: payload.emotions } },
        });
      }
      break;
    }
    case TOPICS.JOURNALS:
      stats.journals += 1;
      break;
    case TOPICS.APPOINTMENTS:
      stats.appointments += 1;
      break;
    case TOPICS.CHAT:
      stats.chat += 1;
      break;
    case TOPICS.THERAPY:
      stats.therapy += 1;
      break;
    case TOPICS.LOAD:
      stats.load += 1;
      break;
    default:
      break;
  }
}

export async function startConsumers() {
  if (!kafkaEnabled) {
    console.log("Kafka consumer disabled (KAFKA_ENABLED=false)");
    return null;
  }

  const consumer = kafka.consumer({
    groupId: process.env.KAFKA_GROUP_ID || "mindease-workers",
  });

  const attempts = Number(process.env.KAFKA_CONNECT_RETRIES || 12);
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await consumer.connect();
      await consumer.subscribe({
        topics: [
          TOPICS.EMOTION_RESULTS,
          TOPICS.JOURNALS,
          TOPICS.APPOINTMENTS,
          TOPICS.CHAT,
          TOPICS.THERAPY,
          TOPICS.LOAD,
        ],
        fromBeginning: false,
      });
      await consumer.run({
        eachMessage: async ({ topic, message }) => {
          try {
            await handleMessage(topic, message.value?.toString() || "{}");
          } catch (err) {
            console.error(`Kafka consumer handler failed [${topic}]:`, err.message);
          }
        },
      });
      console.log("Kafka consumer running");
      return consumer;
    } catch (err) {
      console.warn(`Kafka consumer connect attempt ${i}/${attempts} failed: ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  console.error("Kafka consumer could not connect");
  return null;
}
