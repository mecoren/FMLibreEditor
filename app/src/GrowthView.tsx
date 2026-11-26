// The Growth tab has two views of the records the app keeps of a career: the CA-growth watch, which pays a player's
// climb by hand, and the development board, which asks who gained or lost the most across the whole save. The switch
// keeps its choice across a language reload, as the other tabs do.

import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CaGrowth } from "./CaGrowth";
import { DevelopmentBoard } from "./DevelopmentBoard";
import { growthText as text } from "./labels";
import { restored, useSnapshot } from "./restore";
import "./styles/growth.css";

type GrowthTab = "watch" | "development";

/** A saved value that is not one of the two views starts the tab at the watch. */
const readTab = (value: unknown): GrowthTab => (value === "development" ? "development" : "watch");

const TRIGGER =
  "h-[calc(100%-1px)] flex-1 gap-1.5 rounded-md border border-transparent px-4 py-1 text-sm font-medium " +
  "whitespace-nowrap text-muted-foreground outline-none transition-[color,box-shadow] focus-visible:border-ring " +
  "focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 " +
  "data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm";

export function GrowthView({ version }: { version: number }) {
  const [tab, setTab] = useState(() => restored("growth-tab", readTab));
  useSnapshot("growth-tab", () => tab);

  return (
    <div className="workspace growth-view">
      <div className="growth-tabs">
        <Tabs value={tab} onValueChange={(value: string) => setTab(readTab(value))} className="contents">
          <TabsList
            aria-label={text.nav}
            className="h-9 w-fit shrink-0 justify-center rounded-lg bg-muted p-[3px] text-muted-foreground"
          >
            <TabsTrigger value="watch" className={TRIGGER}>
              {text.nav}
            </TabsTrigger>
            <TabsTrigger value="development" className={TRIGGER}>
              {text.board.tab}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="growth-body">
        {tab === "watch" ? <CaGrowth version={version} /> : <DevelopmentBoard version={version} />}
      </div>
    </div>
  );
}
