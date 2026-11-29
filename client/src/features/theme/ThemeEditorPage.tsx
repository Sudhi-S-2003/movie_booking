import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Monitor, Tablet, Smartphone, Palette, RotateCcw, Undo2, Upload, Save } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { toast } from '../../utils/toast.js';
import { confirmDialog } from '../../utils/confirm.js';
import { useBrandName } from '../tenancy/useTenant.js';
import { Badge, Button, Dropdown, Field, Input, Notice, PageHeader, QueryState, SegmentedControl, Switch, Tabs, Textarea } from '../../components/ui/index.js';
import { errorMessage } from '../platform/format.js';
import { themeApi } from './theme.api.js';
import type { ThemeConfig, ThemeFont } from './theme.types.js';
import { contrastRatio, loadFonts } from './applyTheme.js';
import { ThemePreview } from './ThemePreview.js';
import { ColorField, EditorSection, ImageField, OptionGroup } from './ThemeControls.js';

const TABS = [
  { id: 'brand', label: 'Branding' },
  { id: 'colors', label: 'Colours' },
  { id: 'type', label: 'Typography' },
  { id: 'layout', label: 'Layout' },
  { id: 'home', label: 'Homepage' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const DEVICES = [
  { id: 'desktop', label: 'Desktop', icon: Monitor, width: 1280 },
  { id: 'tablet', label: 'Tablet', icon: Tablet, width: 820 },
  { id: 'mobile', label: 'Mobile', icon: Smartphone, width: 390 },
] as const;
type DeviceId = (typeof DEVICES)[number]['id'];

type Section = keyof ThemeConfig;

/**
 * Website theme editor for resellers (and staff, for the platform portal or a
 * reseller given by `?reseller=<id>`). Edits a draft with a live preview;
 * nothing changes for visitors until "Publish".
 */
export const ThemeEditorPage = () => {
  const [params] = useSearchParams();
  const resellerId = params.get('reseller') ?? undefined;
  const qc = useQueryClient();
  const brandName = useBrandName();

  const editorKey = ['theme', 'editor', resellerId ?? 'self'];
  const query = useQuery({ queryKey: editorKey, queryFn: () => themeApi.editor(resellerId), staleTime: Infinity });

  const [draft, setDraft] = useState<ThemeConfig | null>(null);
  const [saved, setSaved] = useState<ThemeConfig | null>(null);
  const [version, setVersion] = useState(0);
  const [meta, setMeta] = useState({ isPublished: false, hasUnpublishedChanges: false, publishedAt: null as string | null });
  const [tab, setTab] = useState<TabId>('brand');
  const [device, setDevice] = useState<DeviceId>('desktop');

  // Seed local state from the server once per load.
  useEffect(() => {
    if (!query.data) return;
    setDraft(query.data.draft);
    setSaved(query.data.draft);
    setVersion(query.data.version);
    setMeta({ isPublished: query.data.isPublished, hasUnpublishedChanges: query.data.hasUnpublishedChanges, publishedAt: query.data.publishedAt });
  }, [query.data]);

  const dirty = useMemo(() => Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved)), [draft, saved]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (draft) loadFonts([draft.typography.bodyFont, draft.typography.headingFont]);
  }, [draft]);

  type View = Awaited<ReturnType<typeof themeApi.saveDraft>>;
  const accept = (v: View) => {
    setSaved(v.draft);
    setDraft(v.draft);
    setVersion(v.version);
    setMeta({ isPublished: v.isPublished, hasUnpublishedChanges: v.hasUnpublishedChanges, publishedAt: v.publishedAt });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const save = useMutation({
    mutationFn: () => themeApi.saveDraft(draft!, version, resellerId),
    onSuccess: (v) => { accept(v); toast.success('Draft saved. Publish when you are ready to go live.'); },
    onError,
  });

  const publish = useMutation({
    mutationFn: async () => {
      if (dirty) accept(await themeApi.saveDraft(draft!, version, resellerId));
      return themeApi.publish(resellerId);
    },
    onSuccess: (v) => {
      accept(v);
      void qc.invalidateQueries({ queryKey: ['theme', 'published'] });
      toast.success('Your theme is live. Visitors now see the new look.');
    },
    onError,
  });

  const reset = useMutation({
    mutationFn: () => themeApi.reset(resellerId),
    onSuccess: (v) => { accept(v); toast.info('Draft reset to the default theme. Publish to apply it.'); },
    onError,
  });

  const discard = useMutation({
    mutationFn: () => themeApi.discard(resellerId),
    onSuccess: (v) => { accept(v); toast.info('Unpublished changes discarded.'); },
    onError,
  });

  const set = <S extends Section, K extends keyof ThemeConfig[S]>(section: S, key: K, value: ThemeConfig[S][K]) =>
    setDraft((d) => (d ? { ...d, [section]: { ...d[section], [key]: value } } : d));

  const busy = save.isPending || publish.isPending || reset.isPending || discard.isPending;
  const status = dirty ? { value: 'pending', label: 'Unsaved changes' }
    : meta.hasUnpublishedChanges ? { value: 'draft', label: 'Draft not published' }
    : meta.isPublished ? { value: 'published', label: 'Published' }
    : { value: 'default', label: 'Default theme' };

  return (
    <>
      <SEO title="Website theme" />
      <PageHeader
        icon={<Palette className="h-5 w-5" />}
        title="Website theme"
        description="Choose how your website looks to your customers. Changes stay in a draft until you publish them."
        actions={
          <>
            <Badge value={status.value} label={status.label} />
            <Button variant="secondary" onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty || busy}>
              <Save className="h-4 w-4" aria-hidden /> Save draft
            </Button>
            <Button onClick={() => publish.mutate()} loading={publish.isPending} disabled={busy || (!dirty && !meta.hasUnpublishedChanges && meta.isPublished)}>
              <Upload className="h-4 w-4" aria-hidden /> Publish
            </Button>
          </>
        }
      />

      <QueryState isLoading={query.isLoading || (!draft && !query.error)} error={query.error} onRetry={() => void query.refetch()}>
        {draft && (
          <div className="grid gap-5 xl:grid-cols-[400px_minmax(0,1fr)]">
            {/* ── Controls ─────────────────────────────────────────── */}
            <div className="min-w-0 overflow-hidden rounded-card border border-line bg-surface xl:sticky xl:top-0 xl:max-h-[calc(100dvh-10rem)] xl:overflow-y-auto">
              <Tabs<TabId> label="Theme settings" value={tab} onChange={setTab} className="sticky top-0 z-10 bg-surface px-3 pt-3"
                tabs={TABS.map((t) => ({ value: t.id, label: t.label }))} />

              {tab === 'brand' && (
                <>
                  <EditorSection title="Identity" description="Shown in the header, browser tab and emails.">
                    <Field label="Website name" hint={`Leave empty to use "${brandName}".`}>
                      <Input value={draft.brand.siteName} maxLength={60} placeholder={brandName} onChange={(e) => set('brand', 'siteName', e.target.value)} />
                    </Field>
                    <Field label="Tagline" hint="A short line about what you offer.">
                      <Input value={draft.brand.tagline} maxLength={120} onChange={(e) => set('brand', 'tagline', e.target.value)} />
                    </Field>
                  </EditorSection>
                  <EditorSection title="Logo and icon">
                    <ImageField label="Logo" hint="PNG or SVG with a transparent background works best. Up to 300 KB." value={draft.brand.logo} maxKb={300} onChange={(v) => set('brand', 'logo', v)} />
                    <ImageField label="Browser icon (favicon)" hint="A square image, at least 64 × 64 px. Up to 100 KB." value={draft.brand.favicon} maxKb={100} preview="square" onChange={(v) => set('brand', 'favicon', v)} />
                  </EditorSection>
                </>
              )}

              {tab === 'colors' && (
                <>
                  <EditorSection title="Brand colours">
                    <ColorField label="Primary" hint="Links, highlights and active items" value={draft.colors.primary} onChange={(v) => set('colors', 'primary', v)} />
                    <ColorField label="Secondary" hint="Prices and supporting highlights" value={draft.colors.secondary} onChange={(v) => set('colors', 'secondary', v)} />
                    <ColorField label="Accent" hint="Occasional decoration" value={draft.colors.accent} onChange={(v) => set('colors', 'accent', v)} />
                  </EditorSection>
                  <EditorSection title="Page colours">
                    <ColorField label="Page background" value={draft.colors.background} onChange={(v) => set('colors', 'background', v)} />
                    <ColorField label="Cards and panels" value={draft.colors.surface} onChange={(v) => set('colors', 'surface', v)} />
                    <ColorField label="Text" value={draft.colors.text} onChange={(v) => set('colors', 'text', v)} />
                    <ColorField label="Secondary text" hint="Descriptions and hints" value={draft.colors.mutedText} onChange={(v) => set('colors', 'mutedText', v)} />
                    <ContrastWarning label="Text on the page background" fg={draft.colors.text} bg={draft.colors.background} />
                  </EditorSection>
                  <EditorSection title="Buttons, header and footer">
                    <ColorField label="Button background" value={draft.colors.buttonBackground} onChange={(v) => set('colors', 'buttonBackground', v)} />
                    <ColorField label="Button text" value={draft.colors.buttonText} onChange={(v) => set('colors', 'buttonText', v)} />
                    <ContrastWarning label="Button text" fg={draft.colors.buttonText} bg={draft.colors.buttonBackground} />
                    <ColorField label="Header and sidebar" value={draft.colors.header} onChange={(v) => set('colors', 'header', v)} />
                    <ColorField label="Footer" value={draft.colors.footer} onChange={(v) => set('colors', 'footer', v)} />
                  </EditorSection>
                </>
              )}

              {tab === 'type' && (
                <>
                  <EditorSection title="Fonts" description="All fonts are free web fonts that work on every device.">
                    <Field label="Body text font">
                      <Dropdown<ThemeFont> label="Body text font" value={draft.typography.bodyFont} onChange={(v) => set('typography', 'bodyFont', v)}
                        options={query.data!.fonts.map((f) => ({ value: f, label: f }))} />
                    </Field>
                    <Field label="Heading font">
                      <Dropdown<ThemeFont> label="Heading font" value={draft.typography.headingFont} onChange={(v) => set('typography', 'headingFont', v)}
                        options={query.data!.fonts.map((f) => ({ value: f, label: f }))} />
                    </Field>
                  </EditorSection>
                  <EditorSection title="Sizes and weight">
                    <Field label={`Text size: ${draft.typography.baseSize}px`} hint="16px suits most websites. Larger sizes are easier to read.">
                      <input type="range" min={14} max={18} step={1} value={draft.typography.baseSize} onChange={(e) => set('typography', 'baseSize', Number(e.target.value))} className="w-full accent-[var(--color-primary)]" />
                    </Field>
                    <OptionGroup label="Heading size" value={draft.typography.headingScale} onChange={(v) => set('typography', 'headingScale', v)}
                      options={[{ value: 'compact', label: 'Compact' }, { value: 'balanced', label: 'Balanced' }, { value: 'large', label: 'Large' }]} />
                    <OptionGroup label="Heading weight" value={draft.typography.headingWeight} onChange={(v) => set('typography', 'headingWeight', v)}
                      options={[{ value: 500, label: 'Regular' }, { value: 600, label: 'Medium' }, { value: 700, label: 'Bold' }, { value: 800, label: 'Extra bold' }]} />
                  </EditorSection>
                </>
              )}

              {tab === 'layout' && (
                <>
                  <EditorSection title="Shape">
                    <OptionGroup label="Corner roundness" value={draft.appearance.radius} onChange={(v) => set('appearance', 'radius', v)}
                      options={[{ value: 'none', label: 'Square' }, { value: 'small', label: 'Subtle' }, { value: 'medium', label: 'Rounded' }, { value: 'large', label: 'Soft' }, { value: 'extra', label: 'Extra soft' }]} />
                    <OptionGroup label="Buttons" value={draft.appearance.buttonStyle} onChange={(v) => set('appearance', 'buttonStyle', v)}
                      options={[{ value: 'solid', label: 'Solid' }, { value: 'outline', label: 'Outline' }, { value: 'pill', label: 'Pill' }]} />
                    <OptionGroup label="Cards" value={draft.appearance.cardStyle} onChange={(v) => set('appearance', 'cardStyle', v)}
                      options={[{ value: 'bordered', label: 'Bordered' }, { value: 'elevated', label: 'Shadow' }, { value: 'flat', label: 'Flat' }]} />
                  </EditorSection>
                  <EditorSection title="Header and navigation">
                    <OptionGroup label="Header" value={draft.appearance.headerStyle} onChange={(v) => set('appearance', 'headerStyle', v)}
                      options={[{ value: 'bordered', label: 'With divider' }, { value: 'solid', label: 'Solid' }, { value: 'transparent', label: 'Transparent' }]} />
                    <OptionGroup label="Menu links" value={draft.appearance.navStyle} onChange={(v) => set('appearance', 'navStyle', v)}
                      options={[{ value: 'pills', label: 'Pills' }, { value: 'underline', label: 'Underline' }, { value: 'minimal', label: 'Minimal' }]} />
                  </EditorSection>
                  <EditorSection title="Content">
                    <OptionGroup label="Service list" value={draft.appearance.categoryLayout} onChange={(v) => set('appearance', 'categoryLayout', v)}
                      options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }, { value: 'carousel', label: 'Carousel' }]} />
                    <OptionGroup label="Page background" value={draft.appearance.pageBackground} onChange={(v) => set('appearance', 'pageBackground', v)}
                      options={[{ value: 'plain', label: 'Plain' }, { value: 'gradient', label: 'Gradient' }, { value: 'glow', label: 'Soft glow' }]} />
                    <OptionGroup label="Footer" value={draft.appearance.footerStyle} onChange={(v) => set('appearance', 'footerStyle', v)}
                      options={[{ value: 'simple', label: 'Simple' }, { value: 'columns', label: 'Columns' }, { value: 'minimal', label: 'Minimal' }]} />
                  </EditorSection>
                </>
              )}

              {tab === 'home' && (
                <EditorSection title="Banner" description="The large welcome section at the top of your home page.">
                  <Switch label="Show the banner" checked={draft.hero.enabled} onChange={(v) => set('hero', 'enabled', v)} />
                  <Field label="Headline"><Input value={draft.hero.title} maxLength={90} onChange={(e) => set('hero', 'title', e.target.value)} /></Field>
                  <Field label="Supporting text"><Textarea value={draft.hero.subtitle} maxLength={200} rows={3} onChange={(e) => set('hero', 'subtitle', e.target.value)} /></Field>
                  <Field label="Button label"><Input value={draft.hero.ctaLabel} maxLength={30} onChange={(e) => set('hero', 'ctaLabel', e.target.value)} /></Field>
                  <ImageField label="Background image" hint="Optional. Wide images (1600 × 600 px) look best. Up to 500 KB." value={draft.hero.image} maxKb={500} onChange={(v) => set('hero', 'image', v)} />
                </EditorSection>
              )}

              <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4">
                <Button variant="ghost" size="sm" loading={discard.isPending} disabled={busy || (!dirty && !meta.hasUnpublishedChanges)} onClick={async () => {
                  if (!(await confirmDialog({ title: 'Discard unpublished changes?', message: 'The draft goes back to what is live on your website now.', tone: 'warning', confirmText: 'Discard changes' }))) return;
                  discard.mutate();
                }}>
                  <Undo2 className="h-4 w-4" aria-hidden /> Discard changes
                </Button>
                <Button variant="ghost" size="sm" loading={reset.isPending} disabled={busy} onClick={async () => {
                  if (!(await confirmDialog({ title: 'Reset to the default theme?', message: 'Your draft will be replaced with the default theme. Your live website will not change until you publish.', tone: 'warning', confirmText: 'Reset draft' }))) return;
                  reset.mutate();
                }}>
                  <RotateCcw className="h-4 w-4" aria-hidden /> Reset to default
                </Button>
              </div>
            </div>

            {/* ── Preview ──────────────────────────────────────────── */}
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">Live preview</p>
                <SegmentedControl<DeviceId> label="Preview device" size="sm" value={device} onChange={setDevice}
                  options={DEVICES.map((d) => ({ value: d.id, icon: <d.icon className="h-4 w-4" aria-hidden />, label: <span className="hidden sm:inline">{d.label}</span> }))} />
              </div>
              <DeviceFrame width={DEVICES.find((d) => d.id === device)!.width}>
                <ThemePreview theme={draft} siteName={brandName} />
              </DeviceFrame>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
};

/** Scales a fixed-width frame down to fit the available space. */
const DeviceFrame = ({ width, children }: { width: number; children: ReactNode }) => {
  const box = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(width);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setAvailable(entry!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = Math.min(1, available / width);
  const height = 720;
  return (
    <div ref={box} className="w-full">
      <div className="mx-auto overflow-hidden rounded-card border border-line bg-black/20 shadow-xl" style={{ width: width * scale, height: height * scale }}>
        <div className="custom-scrollbar overflow-y-auto" style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          {children}
        </div>
      </div>
    </div>
  );
};

const ContrastWarning = ({ label, fg, bg }: { label: string; fg: string; bg: string }) => {
  const ratio = contrastRatio(fg, bg);
  if (ratio >= 4.5) return null;
  return (
    <Notice tone="warning">{label} may be hard to read (contrast {ratio.toFixed(1)}:1, aim for at least 4.5:1).</Notice>
  );
};
