"use client";
// The starter's version of app/settings/providers/ext-provider-tabs.tsx: the starter's
// "All providers" list comes first on Key providers, and the page opens on it.
import type { ReactNode } from "react";
import AllProvidersView from "./all-providers-view";

export const EXTRA_TABS: { key: string; label: string; view: () => ReactNode; opens?: true }[] = [{ key: "all", label: "All providers", view: () => <AllProvidersView />, opens: true }];
