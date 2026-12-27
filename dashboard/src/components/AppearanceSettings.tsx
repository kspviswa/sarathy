import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@/components/ui/section";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FONT_FACE_DEFAULT,
  applyAppearanceFonts,
  loadFontFamilies,
  readAppFont,
  readComposedFont,
  writeAppFont,
  writeComposedFont,
  type FontListSource,
} from "@/lib/appearanceFonts";
import { ChatFontScaleControl, useChatFontScale } from "@/components/ChatFontScaleControl";
import { useTheme } from "@/lib/theme";
import { THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";

const DEFAULT_OPTION = "__default__";

/**
 * Settings → Appearance (spec 176 §C).
 *
 * Two independent font-face pickers. The list is loaded from the OS via
 * `queryLocalFonts()` on an explicit gesture; otherwise a documented web-safe
 * fallback is shown with an honest note.
 */
export function AppearanceSettings() {
  const [appFont, setAppFont] = useState(() => readAppFont());
  const [composedFont, setComposedFont] = useState(() => readComposedFont());
  const [families, setFamilies] = useState<string[]>([]);
  const [source, setSource] = useState<FontListSource | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    applyAppearanceFonts(appFont, composedFont);
  }, [appFont, composedFont]);

  const persistApp = useCallback((family: string) => {
    const next = family === DEFAULT_OPTION ? FONT_FACE_DEFAULT : family;
    setAppFont(next);
    writeAppFont(next);
    applyAppearanceFonts(next, readComposedFont());
  }, []);

  const persistComposed = useCallback((family: string) => {
    const next = family === DEFAULT_OPTION ? FONT_FACE_DEFAULT : family;
    setComposedFont(next);
    writeComposedFont(next);
    applyAppearanceFonts(readAppFont(), next);
  }, []);

  const loadFonts = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadFontFamilies();
      setFamilies(result.families);
      setSource(result.source);
      setNote(result.note);
    } finally {
      setLoading(false);
    }
  }, []);

  const selectValue = (family: string) =>
    family ? family : DEFAULT_OPTION;

  return (
    <div className="flex flex-col gap-4" data-testid="settings-appearance">
      <Section>
        <SectionHeader>
          <SectionTitle>Appearance</SectionTitle>
        </SectionHeader>
        <SectionContent className="flex flex-col gap-6">
          <ThemePicker />

          <ReadingSize />

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => void loadFonts()}
              disabled={loading}
              data-testid="appearance-load-fonts"
            >
              {loading ? "Loading fonts…" : "Load system fonts"}
            </Button>
            {source === "fallback" && note ? (
              <p
                className="text-xs text-muted-foreground"
                data-testid="appearance-fallback-note"
                role="status"
              >
                {note}
              </p>
            ) : null}
            {source === "system" ? (
              <p
                className="text-xs text-muted-foreground"
                data-testid="appearance-system-note"
                role="status"
              >
                {families.length} font families from this device.
              </p>
            ) : null}
            {source == null ? (
              <p className="text-xs text-muted-foreground" data-testid="appearance-idle-note">
                Load the fonts installed on this device to choose from them below.
              </p>
            ) : null}
          </div>

          <FontFaceField
            id="app-font"
            label="App font"
            description="Menus, titles, lists and settings."
            value={selectValue(appFont)}
            families={familiesWith(families, appFont)}
            onChange={persistApp}
            previewText="Sarathy, Settings, Sessions, Jobs"
            testId="appearance-app-font"
          />

          <FontFaceField
            id="composed-font"
            label="Message font"
            description="What you write and what Sarathy answers."
            value={selectValue(composedFont)}
            families={familiesWith(families, composedFont)}
            onChange={persistComposed}
            previewText="The quick brown fox jumps over the lazy dog."
            testId="appearance-composed-font"
          />
        </SectionContent>
      </Section>
    </div>
  );
}

/** The size of messages and answers; on a phone this is its only place. */
function ReadingSize() {
  const { scale, increase, decrease, reset } = useChatFontScale();
  return (
    <div className="flex items-center justify-between gap-4" data-testid="appearance-reading-size">
      <div className="flex flex-col gap-1">
        <Label>Reading size</Label>
        <p className="text-xs text-muted-foreground">Messages in Chat and answers in Ask.</p>
      </div>
      <ChatFontScaleControl
        scale={scale}
        onIncrease={increase}
        onDecrease={decrease}
        onReset={reset}
        className="bg-foreground/[0.07]"
      />
    </div>
  );
}

/** Every palette at once, so one can be picked by looking. */
function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {THEMES.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={theme === option.id}
          onClick={() => setTheme(option.id)}
          data-testid={`appearance-theme-${option.id}`}
          className={cn(
            "flex flex-col items-center gap-2 rounded-xl px-2 py-3 text-xs transition-colors hover:bg-foreground/5",
            theme === option.id && "bg-foreground/10 font-medium",
          )}
        >
          <span
            className="size-8 rounded-full ring-1 ring-inset ring-foreground/15"
            style={{ backgroundColor: option.swatch }}
            aria-hidden="true"
          />
          {option.label}
        </button>
      ))}
    </div>
  );
}

function familiesWith(families: string[], current: string): string[] {
  if (!current || families.includes(current)) return families;
  return [current, ...families];
}

function FontFaceField({
  id,
  label,
  description,
  value,
  families,
  onChange,
  previewText,
  testId,
}: {
  id: string;
  label: string;
  description: string;
  value: string;
  families: string[];
  onChange: (family: string) => void;
  previewText: string;
  testId: string;
}) {
  const previewFamily =
    value === DEFAULT_OPTION ? undefined : value || undefined;

  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} data-testid={`${testId}-trigger`}>
          <SelectValue placeholder="Default" />
        </SelectTrigger>
        <SelectContent data-testid={`${testId}-list`}>
          <SelectItem value={DEFAULT_OPTION} data-testid={`${testId}-default`}>
            Default
          </SelectItem>
          {families.map((family) => (
            <SelectItem
              key={family}
              value={family}
              data-testid={`${testId}-option`}
              style={{ fontFamily: family }}
            >
              {family}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p
        className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-sm"
        data-testid={`${testId}-preview`}
        style={previewFamily ? { fontFamily: previewFamily } : undefined}
      >
        {previewText}
      </p>
    </div>
  );
}

export default AppearanceSettings;
