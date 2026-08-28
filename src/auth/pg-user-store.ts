import { Pool } from 'pg';
import { UserStore, CreateUserInput, EmailAlreadyExistsError } from './user-store';
import { User } from './types';

export class PgUserStore implements UserStore {
  constructor(private readonly db: Pool) {}

  async create(input: CreateUserInput): Promise<User> {
    try {
      const { rows } = await this.db.query<User>(
        `INSERT INTO users (email, display_name, password_hash, tier)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, display_name, password_hash, tier, created_at`,
        [input.email.toLowerCase(), input.display_name, input.password_hash, input.tier ?? 'free']
      );
      return rows[0];
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') throw new EmailAlreadyExistsError(input.email);
      throw err;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    const { rows } = await this.db.query<User>(
      `SELECT id, email, display_name, password_hash, tier, created_at
       FROM users WHERE email = $1 AND deleted_at IS NULL`,
      [email.toLowerCase()]
    );
    return rows[0] ?? null;
  }

  async findById(id: string): Promise<User | null> {
    const { rows } = await this.db.query<User>(
      `SELECT id, email, display_name, password_hash, tier, created_at
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    return rows[0] ?? null;
  }
}
