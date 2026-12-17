import json
import os
import threading
import time

from kafka import KafkaConsumer, KafkaProducer

EMOTION_JOBS = "mindease.emotion.jobs"
EMOTION_RESULTS = "mindease.emotion.results"


def _brokers():
    return os.getenv("KAFKA_BROKERS", "localhost:9094")


def build_producer():
    return KafkaProducer(
        bootstrap_servers=_brokers().split(","),
        value_serializer=lambda value: json.dumps(value).encode("utf-8"),
        key_serializer=lambda key: key.encode("utf-8") if key else None,
        retries=5,
        linger_ms=10,
    )


def start_emotion_consumer(detect_emotions):
    if os.getenv("KAFKA_ENABLED", "true").lower() == "false":
        print("Kafka consumer disabled")
        return

    def run():
        attempts = int(os.getenv("KAFKA_CONNECT_RETRIES", "12"))
        consumer = None
        producer = None
        for i in range(1, attempts + 1):
            try:
                consumer = KafkaConsumer(
                    EMOTION_JOBS,
                    bootstrap_servers=_brokers().split(","),
                    group_id=os.getenv("KAFKA_GROUP_ID", "mindease-emotion-workers"),
                    auto_offset_reset="latest",
                    enable_auto_commit=True,
                    value_deserializer=lambda raw: json.loads(raw.decode("utf-8")),
                )
                producer = build_producer()
                print("Emotion Kafka consumer connected")
                break
            except Exception as err:
                print(f"Kafka consumer connect attempt {i}/{attempts} failed: {err}")
                time.sleep(3)

        if consumer is None or producer is None:
            print("Emotion Kafka consumer could not connect")
            return

        for message in consumer:
            payload = message.value or {}
            text = payload.get("text") or ""
            journal_id = payload.get("journalId")
            try:
                emotions = detect_emotions(text) if text else ["neutral"]
            except Exception as err:
                print(f"Emotion job failed: {err}")
                emotions = ["neutral"]

            producer.send(
                EMOTION_RESULTS,
                key=journal_id,
                value={
                    "journalId": journal_id,
                    "emotions": emotions,
                    "source": "model-service",
                },
            )

    thread = threading.Thread(target=run, daemon=True, name="kafka-emotion-consumer")
    thread.start()
    return thread
