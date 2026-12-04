import { DataSource } from 'typeorm'
import path from 'path'
import dotenv from 'dotenv'

dotenv.config()

class Database {
  private static instance: DataSource

  private constructor() {}

  public static getInstance(): DataSource {
    if (!Database.instance) {
      const useSsl = process.env.DB_SSL === 'true'
      Database.instance = new DataSource({
        type: 'mysql',
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 33061),
        username: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '123456',
        database: process.env.DB_NAME || 'HDmoVie',
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        synchronize: false,
        logging: process.env.NODE_ENV !== 'production',
        entities: [path.join(__dirname, 'models/**/*.{js,ts}')],
        migrations: [path.join(__dirname, 'migrations/**/*.{js,ts}')],
        migrationsTableName: 'migrations',
        subscribers: [path.join(__dirname, 'subscribers/**/*.{js,ts}')],
      })
    }
    return Database.instance
  }
}

export default Database
export const AppDataSource = Database.getInstance()
