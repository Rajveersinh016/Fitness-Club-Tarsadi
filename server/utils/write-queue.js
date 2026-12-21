/**
 * Fitness Club Tarsadi — Concurrency Write Queue
 * Serializes write operations to Google Sheets to prevent concurrency conflicts and 429 rate limit errors.
 */
'use strict';

class WriteQueue {
  constructor(concurrency = 1) {
    this.concurrency = concurrency;
    this.queue = [];
    this.activeCount = 0;
  }

  enqueue(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.dequeue();
    });
  }

  async dequeue() {
    if (this.activeCount >= this.concurrency || this.queue.length === 0) {
      return;
    }

    this.activeCount++;
    const { task, resolve, reject } = this.queue.shift();

    try {
      const result = await task();
      resolve(result);
    } catch (err) {
      reject(err);
    } finally {
      this.activeCount--;
      this.dequeue();
    }
  }

  get length() {
    return this.queue.length;
  }
}

module.exports = WriteQueue;

