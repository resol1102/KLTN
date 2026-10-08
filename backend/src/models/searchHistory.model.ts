import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

@Entity('search_history')
@Index(['userId', 'createdAt'])
@Index(['createdAt'])
export class SearchHistory {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 120 })
  query!: string

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId!: string | null

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date
}
