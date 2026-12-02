#!/bin/sh
set -eu

kafka_topics() {
  /opt/kafka/bin/kafka-topics.sh \
    --bootstrap-server "${KAFKA_BOOTSTRAP_SERVERS:-kafka:9092}" \
    "$@"
}

for topic in request-events resource-events job-events user-events; do
  kafka_topics \
    --create --if-not-exists \
    --topic "$topic" \
    --partitions "${KAFKA_DEFAULT_PARTITIONS:-3}" \
    --replication-factor "${KAFKA_DEFAULT_REPLICATION_FACTOR:-1}"
done

kafka_topics --list
