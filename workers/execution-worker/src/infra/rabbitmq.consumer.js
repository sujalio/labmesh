import amqp from 'amqplib';

export function createTaskMessageHandler({ executeTask, jobServiceClient, logger = console }) {
  return async (msg) => {
    let task;
    try {
      task = JSON.parse(msg.content.toString());
    } catch {
      return { action: 'nack_dlq', reason: 'invalid_payload' };
    }
    if (!task?.jobId || !task?.jobType) return { action: 'nack_dlq', reason: 'invalid_payload' };
    try {
      const started = await jobServiceClient.startJob(task.jobId);
      const attemptId = started.data?.job?.currentAttemptId || started.job?.currentAttemptId;
      const result = await executeTask({
        jobId: task.jobId,
        attemptId,
        jobType: task.jobType,
        parameters: task.parameters || {},
        durationMs: task.durationMs,
        simulateFailure: Boolean(task.simulateFailure),
      });
      await jobServiceClient.completeJob(task.jobId, {
        attemptId,
        status: result.status,
        output: result.output,
        error: result.error,
      });
      return { action: 'ack' };
    } catch (error) {
      logger.warn?.(
        { event: 'job_execution_failed', reason: error.message },
        'RabbitMQ job processing failed'
      );
      return { action: 'nack_dlq', reason: error.message };
    }
  };
}

export function createRabbitMqConsumer({ url, prefetch = 2, handler, logger = console }) {
  let connection, channel;
  return {
    async start() {
      connection = await amqp.connect(url);
      channel = await connection.createChannel();
      await channel.prefetch(prefetch);
      for (const queue of ['execute-job-queue', 'retry-job-queue', 'cancel-job-queue'])
        await channel.checkQueue(queue);
      for (const queue of ['execute-job-queue', 'retry-job-queue', 'cancel-job-queue'])
        await channel.consume(
          queue,
          async (msg) => {
            if (!msg) return;
            if (queue === 'cancel-job-queue') {
              try {
                JSON.parse(msg.content.toString());
                channel.ack(msg);
              } catch {
                channel.nack(msg, false, false);
              }
              return;
            }
            const result = await handler(msg);
            if (result.action === 'ack') channel.ack(msg);
            else channel.nack(msg, false, false);
          },
          { noAck: false }
        );
      logger.info?.('RabbitMQ consumer started');
    },
    async stop() {
      try {
        await channel?.close();
      } catch {}
      try {
        await connection?.close();
      } catch {}
      channel = undefined;
      connection = undefined;
    },
  };
}
