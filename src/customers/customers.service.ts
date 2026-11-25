import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const CUSTOMERS_DEFAULT_PAGE_SIZE = 20;
export const CUSTOMERS_MAX_PAGE_SIZE = 100;

/** Batch E: what an admin sees about a customer. No password hash, tokens, token version or internal flags. */
export interface CustomerDto {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** All bookings of the customer, any status. */
  bookingsCount: number;
}

export interface CustomerPageDto {
  items: CustomerDto[];
  total: number;
  page: number;
  pageSize: number;
}

/** Only these columns are ever read from `users` for this API. */
const customerSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  emailVerifiedAt: true,
  active: true,
  createdAt: true,
  lastLoginAt: true,
  _count: { select: { customerBookings: true } },
} satisfies Prisma.UserSelect;

type CustomerRow = Prisma.UserGetPayload<{ select: typeof customerSelect }>;

export function toCustomerDto(r: CustomerRow): CustomerDto {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    emailVerified: r.emailVerifiedAt !== null,
    active: r.active,
    createdAt: r.createdAt.toISOString(),
    lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
    bookingsCount: r._count.customerBookings,
  };
}

/** CLIENT accounts only; optional case-insensitive search over name, email and phone. */
export function customerWhere(q?: string): Prisma.UserWhereInput {
  const term = q?.trim();
  return {
    role: 'CLIENT',
    ...(term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
            { phone: { contains: term } },
          ],
        }
      : {}),
  };
}

/** Batch E: ADMIN read-only customer directory (no writes). */
@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: { q?: string; page?: number; pageSize?: number }): Promise<CustomerPageDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? CUSTOMERS_DEFAULT_PAGE_SIZE;
    const where = customerWhere(query.q);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: customerSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items: rows.map(toCustomerDto), total, page, pageSize };
  }
}
