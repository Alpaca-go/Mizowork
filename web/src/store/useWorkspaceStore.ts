import { create } from 'zustand';
import type { AtlasItemRecord, ModelProfileRecord } from '@core/types/index';
import { api, type ProjectBundle, type ProjectSummary } from '../api/client';

export type MainView = 'workspace' | 'atlas';
export type StageTab = 'direction' | 'studio';

interface WorkspaceState {
  view: MainView;
  stageTab: StageTab;
  showSettings: boolean;
  needsToken: boolean;

  profiles: ModelProfileRecord[];
  projects: ProjectSummary[];
  selectedProjectId: string;
  bundle: ProjectBundle | null;
  atlasItems: AtlasItemRecord[];

  busyLabel: string;
  liveProgress: string;
  activeTaskId: string | null;
  error: string;

  setView: (view: MainView) => void;
  setStageTab: (tab: StageTab) => void;
  setShowSettings: (show: boolean) => void;
  setError: (msg: string) => void;
  setLiveEvent: (message: string, taskId?: string | null) => void;

  bootstrap: () => Promise<void>;
  refreshProfiles: () => Promise<void>;
  refreshAtlas: () => Promise<void>;
  refreshBundle: (id?: string) => Promise<void>;
  refreshProjects: (selectId?: string) => Promise<void>;
  selectProject: (id: string) => Promise<void>;
  runTask: (label: string, fn: () => Promise<void>) => Promise<void>;
  cancelActiveTask: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  view: 'workspace',
  stageTab: 'direction',
  showSettings: false,
  needsToken: false,

  profiles: [],
  projects: [],
  selectedProjectId: '',
  bundle: null,
  atlasItems: [],

  busyLabel: '',
  liveProgress: '',
  activeTaskId: null,
  error: '',

  setView: (view) => set({ view }),
  setStageTab: (stageTab) => set({ stageTab }),
  setShowSettings: (showSettings) => set({ showSettings }),
  setError: (error) => set({ error }),
  setLiveEvent: (message, taskId) =>
    set((state) => ({
      liveProgress: message || state.liveProgress,
      activeTaskId: taskId !== undefined ? taskId : state.activeTaskId,
    })),

  bootstrap: async () => {
    try {
      set({ error: '' });
      const [profilesRes, projectsRes, atlasRes] = await Promise.all([
        api.listProfiles(),
        api.listProjects(),
        api.listAtlas(),
      ]);
      const currentSelected = get().selectedProjectId;
      const nextId =
        projectsRes.projects.some((p) => p.id === currentSelected)
          ? currentSelected
          : projectsRes.projects[0]?.id ?? '';
      const bundle = nextId ? await api.getProject(nextId) : null;
      set({
        profiles: profilesRes.profiles,
        projects: projectsRes.projects,
        atlasItems: atlasRes.items,
        selectedProjectId: nextId,
        bundle,
        needsToken: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('TOKEN_REQUIRED')) {
        set({ needsToken: true });
      } else {
        set({ error: msg });
      }
    }
  },

  refreshProfiles: async () => {
    const res = await api.listProfiles();
    set({ profiles: res.profiles });
  },

  refreshAtlas: async () => {
    const res = await api.listAtlas();
    set({ atlasItems: res.items });
  },

  refreshBundle: async (id) => {
    const targetId = id ?? get().selectedProjectId;
    if (!targetId) {
      set({ bundle: null });
      return;
    }
    const data = await api.getProject(targetId);
    if (get().selectedProjectId === targetId) {
      set({ bundle: data });
    }
  },

  refreshProjects: async (selectId) => {
    const res = await api.listProjects();
    const currentSelected = get().selectedProjectId;
    const candidate = selectId !== undefined ? selectId : currentSelected;
    const nextId = res.projects.some((p) => p.id === candidate)
      ? candidate
      : res.projects[0]?.id ?? '';
    const bundle = nextId ? await api.getProject(nextId) : null;
    set({
      projects: res.projects,
      selectedProjectId: nextId,
      bundle,
    });
  },

  selectProject: async (id) => {
    if (!id) {
      set({ selectedProjectId: '', bundle: null });
      return;
    }
    set({ selectedProjectId: id, error: '' });
    try {
      const data = await api.getProject(id);
      if (get().selectedProjectId === id) {
        set({ bundle: data });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  runTask: async (label, fn) => {
    if (get().busyLabel) return;
    set({ busyLabel: label, liveProgress: '', activeTaskId: null, error: '' });
    try {
      await fn();
      const targetId = get().selectedProjectId;
      const [projectsRes, bundle] = await Promise.all([
        api.listProjects(),
        targetId ? api.getProject(targetId) : Promise.resolve(null),
      ]);
      set({
        projects: projectsRes.projects,
        bundle: get().selectedProjectId === targetId ? bundle : get().bundle,
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      // Still refresh bundle on failure/cancel so failed generations or analyses appear in history
      const targetId = get().selectedProjectId;
      if (targetId) {
        api.getProject(targetId).then((b) => {
          if (get().selectedProjectId === targetId) set({ bundle: b });
        }).catch(() => {});
      }
    } finally {
      set({ busyLabel: '', liveProgress: '', activeTaskId: null });
    }
  },

  cancelActiveTask: async () => {
    const taskId = get().activeTaskId;
    if (!taskId) return;
    set({ liveProgress: '正在取消当前任务…' });
    try {
      await api.cancelTask(taskId);
    } catch {
      // ignore cancel errors
    }
  },
}));
