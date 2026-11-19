/**
 * Pure package business rules (W1 S5B), kept free of Nest/Prisma so they can be unit-tested.
 * Approved decisions: D2 (originalPrice > price), D3 (>= 2 unique services), Q1/Q3 (activation needs all services
 * available; an already-active package is not auto-deactivated and can still be edited), Q2 (no price-sum rule).
 */

export const MIN_PACKAGE_SERVICES = 2;

/** D2: when set, originalPrice must be strictly greater than price. */
export function isOriginalPriceValid(price: number, originalPrice: number | null): boolean {
  return originalPrice === null || originalPrice > price;
}

export interface ServiceAvailability {
  id: string;
  active: boolean;
  categoryActive: boolean;
}

/** Ids of services that are inactive or in an inactive category, in the given order. */
export function unavailableServiceIds(services: ServiceAvailability[]): string[] {
  return services.filter((s) => !s.active || !s.categoryActive).map((s) => s.id);
}

/**
 * R2: true only for a Prisma unique-constraint error (P2002) on the ServicePackage slug.
 * Handles the driver-adapter shape seen with @prisma/adapter-pg
 * (`meta.driverAdapterError.cause.constraint.index = "service_packages_slug_key"`) and the classic
 * `meta.target` shape (["slug"] or the index name). Other unique violations are NOT matched.
 */
export function isPackageSlugConflict(err: unknown): boolean {
  const e = err as {
    code?: string;
    meta?: {
      modelName?: string;
      target?: string | string[];
      driverAdapterError?: { cause?: { table?: string; constraint?: { index?: string; fields?: string[] } } };
    };
  } | null;
  if (!e || e.code !== 'P2002') return false;
  const meta = e.meta ?? {};
  const cause = meta.driverAdapterError?.cause;
  const isPackageTable = meta.modelName === 'ServicePackage' || cause?.table === 'service_packages';
  if (!isPackageTable) return false;
  const target = meta.target;
  const targets = Array.isArray(target) ? target : target ? [target] : [];
  return (
    cause?.constraint?.index === 'service_packages_slug_key' ||
    (cause?.constraint?.fields ?? []).includes('slug') ||
    targets.includes('slug') ||
    targets.includes('service_packages_slug_key')
  );
}

/**
 * Q1/Q3: the availability check runs only when the package is being ACTIVATED (inactive -> active, or created
 * active), or when its service list changes while it ends up active. Editing other fields of an active package
 * that is currently hidden (because a service became unavailable later) stays allowed.
 */
export function needsAvailabilityCheck(input: {
  wasActive: boolean;
  willBeActive: boolean;
  servicesChanged: boolean;
}): boolean {
  if (!input.willBeActive) return false;
  return !input.wasActive || input.servicesChanged;
}
