import type { ActorRole, RecommendedRoute, VerificationMethod } from '../shared/types';

export function getSafeHref(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatShortDate(isoOrDate?: string): string {
  if (!isoOrDate) return 'Unknown date';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toISOString().slice(0, 10);
}

export function formatActorRole(actor: ActorRole): string {
  switch (actor) {
    case 'developer':
      return 'Developer';
    case 'workspace_admin':
      return 'Workspace Admin';
    case 'provider_reviewer':
      return 'Provider Reviewer';
  }
}

export function formatVerificationMethod(method: VerificationMethod): string {
  switch (method) {
    case 'tested':
      return 'Tested (Observed)';
    case 'documented':
      return 'Documented';
    case 'unverified':
      return 'Unverified';
  }
}

export function getRouteToneClasses(route: RecommendedRoute): {
  labelColor: string;
  routeCategory: string;
} {
  switch (route) {
    case 'composio_managed':
      return {
        labelColor: 'text-emerald-700',
        routeCategory: 'Managed OAuth Available',
      };
    case 'register_own_app':
      return {
        labelColor: 'text-blue-700',
        routeCategory: 'Register Own OAuth App',
      };
    case 'provider_alternative':
      return {
        labelColor: 'text-blue-700',
        routeCategory: 'Provider-Recommended App Route',
      };
    case 'unverified':
      return {
        labelColor: 'text-amber-800',
        routeCategory: 'Registration Unverified',
      };
  }
}
