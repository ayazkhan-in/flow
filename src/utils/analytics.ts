import posthog from 'posthog-js';
import type { PrompterSettings } from '../types';

const POSTHOG_KEY = (import.meta.env.VITE_POSTHOG_KEY || '').trim();
const POSTHOG_HOST = (import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com').trim();
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

let initialized = false;

function isConfigured(): boolean {
  return Boolean(POSTHOG_KEY && !POSTHOG_KEY.includes('your_project_api_key'));
}

/**
 * Initialize PostHog analytics for the Electron desktop app.
 * Configured for strict privacy: no autocapture, no session replay,
 * no local filesystem paths, and localStorage persistence (works on file://).
 */
export function initAnalytics(settings?: Partial<PrompterSettings>): void {
  if (initialized || !isConfigured()) return;

  try {
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      persistence: 'localStorage',
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_external_dependency_loading: true,
      person_profiles: 'identified_only',
      rageclick: false,
      before_send: (event) => {
        if (!event) return null;
        if (event.properties) {
          // Strip local filesystem URLs/paths (e.g. file:///C:/Users/<name>/...)
          delete event.properties.$current_url;
          delete event.properties.$pathname;
          delete event.properties.$referrer;
          delete event.properties.$referring_domain;
          delete event.properties.$initial_current_url;
          delete event.properties.$session_entry_url;
        }
        return event;
      },
    });

    posthog.register({
      app: 'flow',
      environment: import.meta.env.MODE,
      app_version: APP_VERSION,
      runtime: window.electronAPI?.isElectron ? 'electron' : 'web',
    });

    if (settings?.analyticsEnabled === false) {
      posthog.opt_out_capturing();
    } else {
      posthog.opt_in_capturing();
    }

    initialized = true;
  } catch (err) {
    console.warn('[Analytics] PostHog initialization failed:', err);
  }
}

export function setAnalyticsEnabled(enabled: boolean): void {
  if (!initialized) return;
  try {
    if (enabled) {
      posthog.opt_in_capturing();
    } else {
      posthog.opt_out_capturing();
    }
  } catch (err) {
    console.warn('[Analytics] Failed to update opt-in state:', err);
  }
}

export function trackEvent(
  eventName: string,
  properties?: Record<string, string | number | boolean | null | undefined>
): void {
  if (!initialized) return;
  try {
    posthog.capture(eventName, properties);
  } catch (err) {
    console.warn('[Analytics] Failed to track event:', eventName, err);
  }
}

export function registerAnalyticsContext(
  properties: Record<string, string | number | boolean | null | undefined>
): void {
  if (!initialized) return;
  try {
    posthog.register(properties);
  } catch {
    // Ignore registration errors
  }
}
