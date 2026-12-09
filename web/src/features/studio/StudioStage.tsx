import { useEffect, useRef, useState } from 'react';
import type { AtlasItemRecord, GenerationRecord, ModelProfileRecord, RejectReasonCode } from '@core/types/index';
import { api, type ProjectBundle } from '../../api/client';
import { AcceptanceBar } from './AcceptanceBar';
import { CanvasViewer } from './CanvasViewer';
import { DirectorPanel, type DirectorControlsState, type SpaceRefOption } from './DirectorPanel';

export function StudioStage({
  bundle,
  atlasItems,
  imageProfiles,
  busy,
  onRunTask,
  onAtlasChanged,
}: {
  bundle: ProjectBundle;
  atlasItems: AtlasItemRecord[];
  imageProfiles: ModelProfileRecord[];
  busy: boolean;
  onRunTask: (label: string, fn: () => Promise<void>) => Promise<void>;
  onAtlasChanged: () => Promise<void>;
}) {
  const { project, assets, specs, generations } = bundle;
  const activeSpec = specs.find((s) => s.id === project.activeSpecId) ?? specs[0] ?? null;
  const logoAsset = assets.find((a) => a.role === 'brand_logo') ?? null;
  const ipAsset = assets.find((a) => a.role === 'brand_ip') ?? null;
  const spaceRefAssets = assets.filter((a) => a.role === 'space_reference' && a.mimeType.startsWith('image/'));

  const spaceRefOptions: SpaceRefOption[] = [
    ...spaceRefAssets.map((a) => ({
      key: `asset:${a.id}`,
      label: `[项目参考] ${a.originalName}`,
    })),
    ...atlasItems.flatMap((item) =>
      item.images.map((img) => ({
        key: `atlas:${img.id}`,
        label: `[${item.kind === 'accepted_case' ? '已验收案例' : '参考图集'}] ${item.title} · ${img.originalName}`,
      })),
    ),
  ];

  const defaultImgProfileId =
    imageProfiles.find((p) => p.isDefault && p.hasApiKey)?.id ??
    imageProfiles.find((p) => p.hasApiKey)?.id ??
    imageProfiles[0]?.id ??
    '';

  const [controls, setControls] = useState<DirectorControlsState>(() => ({
    sceneType: 'reception',
    shotType: 'three_quarter_wide',
    aspectRatio: '16:9',
    logoMode: logoAsset ? 'in_image' : 'reserved',
    pricePolicy: 'none',
    useSpaceRef: spaceRefAssets.length > 0,
    selectedSpaceRefKey: spaceRefAssets[0] ? `asset:${spaceRefAssets[0].id}` : spaceRefOptions[0]?.key ?? '',
    useIpRef: Boolean(ipAsset),
    useLogoRef: Boolean(logoAsset),
    selectedAtlasIds: [],
    selectedImageProfileId: defaultImgProfileId,
    extraInstruction: '',
    finalPrompt: '',
    negativePrompt: '',
    warnings: [],
  }));
  const [directorPrompt, setDirectorPrompt] = useState('');
  const [selectedGenId, setSelectedGenId] = useState<string>(generations[0]?.id ?? '');
  const [compareGenId, setCompareGenId] = useState<string>('');

  // Auto-enable newly uploaded brand/space references when they appear for the first time
  const prevAssetIds = useRef({ logo: logoAsset?.id ?? '', ip: ipAsset?.id ?? '', space: spaceRefAssets[0]?.id ?? '' });
  useEffect(() => {
    const nextLogo = logoAsset?.id ?? '';
    const nextIp = ipAsset?.id ?? '';
    const nextSpace = spaceRefAssets[0]?.id ?? '';
    const firstOptKey = spaceRefAssets[0] ? `asset:${spaceRefAssets[0].id}` : spaceRefOptions[0]?.key ?? '';

    setControls((cur) => {
      const patch: Partial<DirectorControlsState> = {};
      if (!prevAssetIds.current.logo && nextLogo) {
        patch.useLogoRef = true;
        patch.logoMode = 'in_image';
      }
      if (!prevAssetIds.current.ip && nextIp) {
        patch.useIpRef = true;
      }
      if (!prevAssetIds.current.space && nextSpace) {
        patch.useSpaceRef = true;
        patch.selectedSpaceRefKey = `asset:${nextSpace}`;
      } else if (cur.selectedSpaceRefKey && !spaceRefOptions.some((o) => o.key === cur.selectedSpaceRefKey)) {
        patch.selectedSpaceRefKey = firstOptKey;
      } else if (!cur.selectedSpaceRefKey && firstOptKey) {
        patch.selectedSpaceRefKey = firstOptKey;
      }
      return Object.keys(patch).length > 0 ? { ...cur, ...patch } : cur;
    });
    prevAssetIds.current = { logo: nextLogo, ip: nextIp, space: nextSpace };
  }, [logoAsset?.id, ipAsset?.id, spaceRefOptions.map((o) => o.key).join(',')]);

  useEffect(() => {
    if (
      defaultImgProfileId &&
      (!controls.selectedImageProfileId ||
        !imageProfiles.some((p) => p.id === controls.selectedImageProfileId))
    ) {
      setControls((cur) => ({ ...cur, selectedImageProfileId: defaultImgProfileId }));
    }
  }, [defaultImgProfileId, imageProfiles, controls.selectedImageProfileId]);

  const succeededGens = generations.filter((g) => g.status === 'succeeded' && g.outputPath);
  const currentGen = generations.find((g) => g.id === selectedGenId) ?? generations[0] ?? null;
  const compareGen = compareGenId ? succeededGens.find((g) => g.id === compareGenId) ?? null : null;

  const activeSpaceOpt =
    controls.useSpaceRef && spaceRefOptions.length > 0
      ? (spaceRefOptions.find((o) => o.key === controls.selectedSpaceRefKey) ?? spaceRefOptions[0]!)
      : null;

  const spaceReferenceAssetId = activeSpaceOpt?.key.startsWith('asset:')
    ? activeSpaceOpt.key.slice('asset:'.length)
    : null;
  const spaceReferenceAtlasImageId = activeSpaceOpt?.key.startsWith('atlas:')
    ? activeSpaceOpt.key.slice('atlas:'.length)
    : null;

  function patchControls(patch: Partial<DirectorControlsState>) {
    setControls((cur) => ({ ...cur, ...patch }));
  }

  function reusePrompt(gen: GenerationRecord) {
    setDirectorPrompt(gen.directorPrompt);
    patchControls({
      sceneType: gen.sceneType,
      shotType: gen.shotType,
      aspectRatio: gen.aspectRatio,
      logoMode: gen.logoMode,
      pricePolicy: gen.pricePolicy,
      finalPrompt: gen.finalPrompt,
      negativePrompt: gen.negativePrompt,
    });
  }

  async function handleDistill(useLlm: boolean) {
    await onRunTask(useLlm ? 'Prompt Director 正在蒸馏视觉导演提示词' : '正在生成确定性初稿', async () => {
      const res = await api.distillPrompt(project.id, {
        mode: 'distill',
        specId: activeSpec?.id,
        sceneType: controls.sceneType,
        shotType: controls.shotType,
        aspectRatio: controls.aspectRatio,
        logoMode: controls.logoMode,
        pricePolicy: controls.pricePolicy,
        hasSpaceRef: Boolean(activeSpaceOpt),
        hasIpRef: Boolean(controls.useIpRef && ipAsset),
        hasLogoRef: Boolean(controls.useLogoRef && logoAsset && controls.logoMode === 'in_image'),
        extraInstruction: controls.extraInstruction,
        atlasIds: controls.selectedAtlasIds,
        imageProfileId: controls.selectedImageProfileId || undefined,
        useLlm,
      });
      setDirectorPrompt(res.prompt);
      patchControls({
        finalPrompt: res.prompt,
        negativePrompt: res.negativePrompt,
        warnings: res.warnings,
      });
    });
  }

  async function handleRefine(refinement: string) {
    if (!controls.finalPrompt.trim()) return;
    await onRunTask('Prompt Director 正在按一句话微调提示词', async () => {
      const res = await api.distillPrompt(project.id, {
        mode: 'refine',
        sceneType: controls.sceneType,
        shotType: controls.shotType,
        aspectRatio: controls.aspectRatio,
        logoMode: controls.logoMode,
        pricePolicy: controls.pricePolicy,
        hasSpaceRef: Boolean(activeSpaceOpt),
        hasIpRef: Boolean(controls.useIpRef && ipAsset),
        hasLogoRef: Boolean(controls.useLogoRef && logoAsset && controls.logoMode === 'in_image'),
        currentPrompt: controls.finalPrompt,
        currentNegativePrompt: controls.negativePrompt,
        refinement,
      });
      patchControls({
        finalPrompt: res.prompt,
        negativePrompt: res.negativePrompt,
        warnings: res.warnings,
      });
    });
  }

  async function handleGenerate() {
    if (!controls.finalPrompt.trim()) return;
    await onRunTask('正在渲染商业空间效果图', async () => {
      const { generation, warnings } = await api.generate(project.id, {
        specId: activeSpec?.id ?? null,
        parentGenerationId: currentGen?.status === 'succeeded' ? currentGen.id : null,
        sceneType: controls.sceneType,
        shotType: controls.shotType,
        aspectRatio: controls.aspectRatio,
        logoMode: controls.logoMode,
        pricePolicy: controls.pricePolicy,
        directorPrompt: directorPrompt || controls.finalPrompt,
        finalPrompt: controls.finalPrompt,
        negativePrompt: controls.negativePrompt,
        spaceReferenceAssetId,
        spaceReferenceAtlasImageId,
        ipAssetId: controls.useIpRef && ipAsset ? ipAsset.id : null,
        logoAssetId: controls.useLogoRef && logoAsset && controls.logoMode === 'in_image' ? logoAsset.id : null,
        atlasIds: controls.selectedAtlasIds,
        profileId: controls.selectedImageProfileId || undefined,
      });
      setSelectedGenId(generation.id);
      patchControls({ warnings });
    });
  }

  async function handleAccept(decision: 'accepted' | 'rejected', reasons: RejectReasonCode[], note: string) {
    if (!currentGen) return;
    await onRunTask('正在保存人工验收结论', async () => {
      await api.acceptGeneration(currentGen.id, { decision, reasons, note });
    });
  }

  async function handlePromote() {
    if (!currentGen) return;
    await onRunTask('正在沉淀为参考图集案例', async () => {
      await api.promoteToAtlas(currentGen.id);
      await onAtlasChanged();
    });
  }

  return (
    <div className="mz-studio-grid">
      <section className="mz-canvas-pane">
        <CanvasViewer
          generations={generations}
          currentGen={currentGen}
          compareGen={compareGen}
          onSelectGen={(id) => {
            setSelectedGenId(id);
            if (compareGenId === id) setCompareGenId('');
          }}
          onReusePrompt={reusePrompt}
          acceptanceSlot={
            currentGen && currentGen.status === 'succeeded' && currentGen.outputPath ? (
              <AcceptanceBar
                projectName={project.name}
                currentGen={currentGen}
                succeededCount={succeededGens.length}
                isComparing={Boolean(compareGen)}
                busy={busy}
                onToggleCompare={() =>
                  setCompareGenId((cur) =>
                    cur ? '' : succeededGens.find((g) => g.id !== currentGen.id)?.id ?? '',
                  )
                }
                onReusePrompt={() => reusePrompt(currentGen)}
                onAccept={handleAccept}
                onPromote={handlePromote}
              />
            ) : null
          }
        />
      </section>

      <DirectorPanel
        state={controls}
        hasActiveSpec={Boolean(activeSpec)}
        logoAsset={logoAsset}
        ipAsset={ipAsset}
        spaceRefOptions={spaceRefOptions}
        atlasItems={atlasItems}
        imageProfiles={imageProfiles}
        busy={busy}
        onChange={patchControls}
        onDistill={handleDistill}
        onRefine={handleRefine}
        onGenerate={handleGenerate}
      />
    </div>
  );
}
