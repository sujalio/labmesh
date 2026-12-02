#!/bin/sh
set -eu

: "${RABBITMQ_USER:?RABBITMQ_USER must be set}"
: "${RABBITMQ_PASSWORD:?RABBITMQ_PASSWORD must be set}"
if [ "$RABBITMQ_USER" = "guest" ]; then
  echo 'Guest user is forbidden' >&2
  exit 1
fi

rabbitmqadmin --host rabbitmq --port 15672 --username "$RABBITMQ_USER" --password "$RABBITMQ_PASSWORD" --non-interactive definitions import --file /etc/rabbitmq/definitions.json
rabbitmqadmin --host rabbitmq --port 15672 --username "$RABBITMQ_USER" --password "$RABBITMQ_PASSWORD" --non-interactive queues list --columns name
