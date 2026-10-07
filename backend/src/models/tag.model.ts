import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm'

@Entity('tags')
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 100, unique: true })
  name!: string

  @Column({ type: 'int', unsigned: true, default: 0 })
  usageCount: number = 0

  @Column({ type: 'datetime', nullable: true })
  lastUsedAt?: Date
}
