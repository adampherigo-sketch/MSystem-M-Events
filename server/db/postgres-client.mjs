import pg from 'pg';

const { Pool } = pg;

export class PostgresClient {
  constructor({ databaseUrl, max = 5, idleTimeoutMillis = 10000 } = {}) {
    if (!databaseUrl) {
      throw new Error('M_EVENTS_DATABASE_URL is required for PostgreSQL storage.');
    }

    this.pool = new Pool({ connectionString: databaseUrl, max, idleTimeoutMillis });
  }

  query(text, values) {
    return this.pool.query(text, values);
  }

  async transaction(callback) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async check() {
    await this.query('SELECT 1');
  }

  async close() {
    await this.pool.end();
  }
}
