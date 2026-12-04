export function loadEnv(envSource = process.env) {
  const port = Number(envSource.PORT || 3100);
  const prefetch = Number(envSource.WORKER_PREFETCH || 2);
  const callbackTimeoutMs = Number(envSource.CALLBACK_TIMEOUT_MS || 5000);
  const rabbitmqUrl = envSource.RABBITMQ_URL || '';
  const jobServiceUrl = envSource.JOB_SERVICE_URL || 'http://job-service:3004';
  const internalServiceToken = (envSource.INTERNAL_SERVICE_TOKEN || '').trim();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1-65535');
  if (!Number.isInteger(prefetch) || prefetch < 1)
    throw new Error('WORKER_PREFETCH must be positive');
  if (!Number.isInteger(callbackTimeoutMs) || callbackTimeoutMs < 1)
    throw new Error('CALLBACK_TIMEOUT_MS must be positive');
  if (rabbitmqUrl && !/^amqps?:\/\//i.test(rabbitmqUrl))
    throw new Error('RABBITMQ_URL must use amqp:// or amqps://');
  if (!/^https?:\/\/[^\s/]+$/.test(jobServiceUrl)) throw new Error('Invalid JOB_SERVICE_URL');
  if (rabbitmqUrl && internalServiceToken.length < 32)
    throw new Error('INTERNAL_SERVICE_TOKEN must be at least 32 characters');
  return Object.freeze({
    port,
    prefetch,
    callbackTimeoutMs,
    rabbitmqUrl,
    jobServiceUrl,
    internalServiceToken,
  });
}
