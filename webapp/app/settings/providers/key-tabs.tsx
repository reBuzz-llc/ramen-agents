"use client";

import { useEffect, useState } from "react";
import { Segmented } from "../../summary-parts";
import FindsView from "./finds-view";
import KeyOverviewView from "./key-overview-view";
import ReportsView from "./reports-view";
import { EXTRA_TABS } from "./ext-provider-tabs";

export default function KeyTabs() {
  const [tab, setTab] = useState<string>(EXTRA_TABS.find((x) => x.opens)?.key ?? "overview");
  useEffect(() => {
    const read = () => {
      if (window.location.hash === "#finds") setTab("finds");
    };
    const t = setTimeout(read, 0);
    window.addEventListener("hashchange", read);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", read);
    };
  }, []);
  return (
    <div>
      <div className="mb-5">
        <Segmented<string>
          label="View"
          value={tab}
          onChange={setTab}
          options={[
            ...EXTRA_TABS.map((x) => ({ key: x.key, label: x.label })),
            { key: "overview", label: "AI" },
            { key: "other", label: "Other" },
            { key: "finds", label: "Finds" },
            { key: "reports", label: "Usage" },
          ]}
        />
      </div>
      {EXTRA_TABS.find((x) => x.key === tab) ? (
        EXTRA_TABS.find((x) => x.key === tab)!.view()
      ) : tab === "overview" ? (
        <KeyOverviewView scope="ai" />
      ) : tab === "other" ? (
        <KeyOverviewView scope="other" />
      ) : tab === "finds" ? (
        <FindsView />
      ) : (
        <ReportsView />
      )}
    </div>
  );
}
