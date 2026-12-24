import { z } from "zod";
import {
  builtInProfiles,
  generateGenericProfile,
  resolveProfiles,
  profileSchema,
  type Profile,
  globalSettingsSchema,
  createDefaultGlobalSettings,
  type GlobalSettings,
  providerDefinitions,
  suggestionFetchLogSchema,
  type SuggestionFetchLog,
} from "libcoreply";

export const STORAGE_KEYS = {
  providerId: "providerId",
  globalSettings: "globalSettings",
  masterSwitch: "masterSwitch",
  selectedApps: "selectedApps",
  profiles: "profiles",
  suggestionFetchLogs: "suggestionFetchLogs",
} as const;

export function providerConfigKey(providerId: string) {
  return `${providerId}.providerConfig`;
}

// A persistence port, implemented by each platform's storage adapter.
interface StoragePort {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export class CoreplyStorageManager {
  private writes: Promise<void> = Promise.resolve();
  private readonly persistence: StoragePort;
  private readonly platform: Profile["platform"];

  constructor(persistence: StoragePort, platform: Profile["platform"]) {
    this.persistence = persistence;
    this.platform = platform;
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writes.then(operation);
    this.writes = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private async readJson(key: string) {
    const value = await this.persistence.getItem(key);
    return value === null ? undefined : (JSON.parse(value) as unknown);
  }

  async hasSavedSettings() {
    const keys = [
      STORAGE_KEYS.providerId,
      STORAGE_KEYS.globalSettings,
      STORAGE_KEYS.selectedApps,
    ];
    const values = await Promise.all(keys.map((key) => this.persistence.getItem(key)));
    return values.some((value) => value !== null);
  }

  async loadProviderId() {
    const providerId =
      (await this.persistence.getItem(STORAGE_KEYS.providerId)) ??
      "coreplyCloudStateful";
    if (
      !Object.prototype.hasOwnProperty.call(providerDefinitions, providerId)
    ) {
      throw new Error(`Unknown provider: ${providerId}`);
    }
    return providerId as keyof typeof providerDefinitions;
  }

  async loadProviderSettings() {
    await this.writes;
    const [providerId, entries] = await Promise.all([
      this.loadProviderId(),
      Promise.all(Object.keys(providerDefinitions).map(
        async (id) => [id, await this.loadProviderConfig(id)] as const,
      )),
    ]);
    return { providerId, configs: Object.fromEntries(entries) };
  }

  async loadGlobalSettings() {
    const saved = await this.readJson(STORAGE_KEYS.globalSettings);
    return saved === undefined
      ? createDefaultGlobalSettings()
      : globalSettingsSchema.parse(saved);
  }

  async loadSettings() {
    const [{ providerId, configs }, globalSettings, selectedApps, profiles] =
      await Promise.all([
        this.loadProviderSettings(),
        this.loadGlobalSettings(),
        this.loadSelectedApps(),
        this.loadProfiles(),
      ]);
    // Runtime consumers expect objects even for providers without a saved draft.
    const providerConfigs = Object.fromEntries(
      Object.entries(providerDefinitions).map(([id, definition]) => [
        id, configs[id] ?? JSON.parse(JSON.stringify(definition.settingsDefaults)),
      ]),
    );
    return { providerId, providerConfigs, globalSettings, selectedApps, profiles };
  }

  async loadSelectedApps() {
    const selected = await this.readSelectedApps();
    if (selected !== undefined) return selected;
    return this.platform === "web"
      ? builtInProfiles.filter((profile) => profile.platform === "web").map(
          (profile) => profile.id,
        )
      : [];
  }

  private async readSelectedApps() {
    const value = await this.readJson(STORAGE_KEYS.selectedApps);
    return value === undefined ? undefined : z.array(z.string()).parse(value);
  }

  saveSelectedApps(ids: string[]) {
    return this.mutate(() =>
      this.persistence.setItem(
        STORAGE_KEYS.selectedApps,
        JSON.stringify(z.array(z.string()).parse(ids)),
      ),
    );
  }

  saveProviderId(id: string) {
    return this.mutate(() =>
      this.persistence.setItem(STORAGE_KEYS.providerId, id),
    );
  }

  async loadProviderConfig(id: string) {
    const provider =
      providerDefinitions[id as keyof typeof providerDefinitions];
    if (!provider) throw new Error(`Unknown provider: ${id}`);
    const value = await this.readJson(providerConfigKey(id));
    return value === undefined ? null : z.record(z.string(), z.unknown()).parse(value);
  }

  deleteProviderConfig(id: string) {
    return this.mutate(async () => {
      if (id === await this.loadProviderId()) {
        throw new Error("Cannot delete the default provider");
      }
      const profiles = await this.readProfiles();
      if (profiles?.some(profile => profile.providerId === id)) {
        await this.writeProfiles(profiles.map(profile =>
          profile.providerId === id ? { ...profile, providerId: null } : profile,
        ));
      }
      await this.persistence.removeItem(providerConfigKey(id));
    });
  }

  saveProviderConfig(id: string, config: Record<string, unknown>) {
    if (!Object.hasOwn(providerDefinitions, id)) throw new Error(`Unknown provider: ${id}`);
    // Persist drafts, including cleared fields. Validate before use, not on save.
    const json = JSON.stringify(z.record(z.string(), z.unknown()).parse(config));
    return this.mutate(() => this.persistence.setItem(providerConfigKey(id), json));
  }

  saveGlobalSettings(settings: GlobalSettings) {
    return this.mutate(() =>
      this.persistence.setItem(
        STORAGE_KEYS.globalSettings,
        JSON.stringify(globalSettingsSchema.parse(settings)),
      ),
    );
  }

  async loadMasterSwitch() {
    return (
      (await this.persistence.getItem(STORAGE_KEYS.masterSwitch)) !== "false"
    );
  }

  saveMasterSwitch(enabled: boolean) {
    return this.mutate(() =>
      this.persistence.setItem(STORAGE_KEYS.masterSwitch, String(enabled)),
    );
  }

  private async readProfiles() {
    const value = await this.readJson(STORAGE_KEYS.profiles);
    return value === undefined
      ? undefined
      : z.array(profileSchema).parse(value);
  }

  loadProfiles(): Promise<Profile[]> {
    return this.mutate(async () => {
      const stored = await this.readProfiles();
      return resolveProfiles(stored ?? [], this.platform).map((profile) => {
        if (profile.providerId == null) {
          const { providerId, ...rest } = profile;
          return rest;
        }
        return profile;
      });
    });
  }

  private writeProfiles(profiles: Profile[]) {
    return this.persistence.setItem(
      STORAGE_KEYS.profiles,
      JSON.stringify(profiles),
    );
  }

  saveProfile(profile: Profile) {
    const parsed = profileSchema.parse(profile);
    if (parsed.platform !== this.platform)
      throw new Error("Profile platform does not match storage platform");
    return this.mutate(async () => {
      const profiles = (await this.readProfiles()) ?? [];
      await this.writeProfiles([
        ...profiles.filter((entry) => entry.id !== parsed.id),
        parsed,
      ]);
    });
  }

  deleteProfile(id: string) {
    if (this.platform !== "web")
      throw new Error("Android profiles can only be reset");
    if (builtInProfiles.some((profile) => profile.platform === "web" && profile.id === id))
      throw new Error("Built-in profiles can only be reset");
    return this.mutate(async () => {
      await this.writeProfiles(
        ((await this.readProfiles()) ?? []).filter(
          (profile) => profile.id !== id,
        ),
      );
      await this.persistence.setItem(
        STORAGE_KEYS.selectedApps,
        JSON.stringify(
          (await this.loadSelectedApps()).filter((entry) => entry !== id),
        ),
      );
    });
  }

  async prepareAndroidProfiles(
    apps: { packageName: string; appName: string }[],
  ) {
    if (this.platform !== "android")
      throw new Error("Installed app discovery is Android-only");
    return this.mutate(async () => {
      const profiles = (await this.readProfiles()) ?? [];
      await this.writeProfiles(
        profiles.flatMap((profile) => {
          const app = apps.find((entry) => entry.packageName === profile.id);
          return app ? [{ ...profile, displayName: app.appName }] : [];
        }),
      );
      const installed = new Set(apps.map((app) => app.packageName));
      const selected = await this.readSelectedApps();
      await this.persistence.setItem(
        STORAGE_KEYS.selectedApps,
        JSON.stringify(
          selected === undefined
            ? builtInProfiles
                .filter(
                  (profile) =>
                    profile.platform === "android" && installed.has(profile.id),
                )
                .map((profile) => profile.id)
            : selected.filter((id) => installed.has(id)),
        ),
      );
    });
  }

  resetProfile(profile: Profile) {
    if (profile.platform !== this.platform)
      throw new Error("Profile platform does not match storage platform");
    const preset = builtInProfiles.find(
      (entry) => entry.platform === this.platform && entry.id === profile.id,
    );
    let next: Profile;
    if (profile.platform === "android") {
      if (profile.displayName === undefined)
        throw new Error("Installed app name is missing");
      next = preset
        ? { ...profileSchema.parse(preset), displayName: profile.displayName }
        : generateGenericProfile(profile.id, profile.displayName);
    } else {
      if (!preset) throw new Error("Custom web profiles cannot be reset");
      next = profileSchema.parse(preset);
    }
    return this.mutate(async () => {
      const profiles = ((await this.readProfiles()) ?? []).filter(
        (entry) => entry.id !== profile.id,
      );
      await this.writeProfiles(profiles);
      return next;
    });
  }

  async loadSuggestionFetchLogs() {
    const value = await this.readJson(STORAGE_KEYS.suggestionFetchLogs);
    return value === undefined
      ? []
      : z.array(suggestionFetchLogSchema).parse(value);
  }

  appendSuggestionFetchLog(log: SuggestionFetchLog) {
    const parsed = suggestionFetchLogSchema.parse(log);
    return this.mutate(async () => {
      const logs = [...(await this.loadSuggestionFetchLogs()), parsed].slice(
        -10,
      );
      await this.persistence.setItem(
        STORAGE_KEYS.suggestionFetchLogs,
        JSON.stringify(logs),
      );
    });
  }

  clearSuggestionFetchLogs() {
    return this.mutate(() =>
      this.persistence.removeItem(STORAGE_KEYS.suggestionFetchLogs),
    );
  }
}
