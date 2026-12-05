import type {
  AssetFrameId,
  AssetVersion,
  BiomeContentId,
  CardContentId,
  ContentId,
  ContentRevision,
  DeviceContentId,
  HazardContentId,
  PlantContentId,
  TuningRevision
} from "./ids.js";

export interface ContentDefinition<Id extends ContentId = ContentId> {
  readonly id: Id;
  readonly tags: readonly string[];
  readonly behavior: string;
  readonly assetBinding?: AssetFrameId;
}

export interface ContentManifest {
  readonly schemaRevision: number;
  readonly contentRevision: ContentRevision;
  readonly tuningRevision: TuningRevision;
  readonly plants: readonly ContentDefinition<PlantContentId>[];
  readonly cards: readonly ContentDefinition<CardContentId>[];
  readonly devices: readonly ContentDefinition<DeviceContentId>[];
  readonly biomes: readonly ContentDefinition<BiomeContentId>[];
  readonly hazards: readonly ContentDefinition<HazardContentId>[];
}

export interface AssetFootprint {
  readonly width: number;
  readonly height: number;
  readonly tiles?: number;
  readonly anchor?: string;
}

export interface AssetSortAnchor {
  readonly x: number;
  readonly y: number;
}

export interface AssetFrameManifest {
  /** Physical atlas pixels per logical pixel; baked clay assets use 3. */
  readonly resolution?: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly footprint?: AssetFootprint;
  readonly sortAnchor?: AssetSortAnchor;
  readonly pivot?: { readonly x: number; readonly y: number };
  readonly category?: string;
  readonly direction?: string;
  readonly timingMs?: number;
  readonly collision?: Readonly<Record<string, unknown>>;
  readonly tags?: readonly string[];
}

export interface AssetAtlasManifest {
  readonly id: string;
  readonly category?: string;
  readonly image: string;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
  readonly format?: string;
  readonly padding?: number;
  readonly allowRotation?: boolean;
  readonly frames: Readonly<Record<AssetFrameId, AssetFrameManifest>>;
}

export interface AssetAnimationManifest {
  readonly id: string;
  readonly atlas?: string;
  readonly category?: string;
  readonly frames: readonly AssetFrameId[];
  readonly fps: number;
  readonly frameDurationMs?: number;
  readonly loop: boolean;
  readonly facings: readonly string[];
  readonly mirrorFacings?: Readonly<Record<string, string>>;
  readonly direction?: string;
  readonly collision?: Readonly<Record<string, unknown>>;
  readonly footprint?: AssetFootprint;
}

export interface AssetContentBinding {
  readonly kind: string;
  readonly category: string;
  readonly frame?: AssetFrameId;
  readonly frames?: readonly AssetFrameId[];
  readonly animation?: string;
  readonly animations?: readonly string[];
  readonly facings?: readonly string[];
  readonly mirrorFacings?: Readonly<Record<string, string>>;
  readonly states?: Readonly<Record<string, AssetFrameId>>;
  readonly ground?: readonly AssetFrameId[];
  readonly decor?: readonly AssetFrameId[];
  readonly node?: readonly AssetFrameId[];
  readonly atlas?: string;
  readonly image?: string;
  readonly purpose?: string;
  readonly tags?: readonly string[];
}

export interface AssetPaletteManifest {
  readonly name: string;
  readonly count: number;
  readonly outline?: string;
  readonly hex: readonly string[];
  readonly ramps: Readonly<Record<string, readonly string[]>>;
}

export interface AssetPaletteSwapManifest {
  readonly sourceRamp: string;
  readonly outfits: Readonly<Record<string, { readonly ramp: string; readonly indices: readonly string[] }>>;
  readonly authoredFacing?: readonly string[];
  readonly mirrorFacing?: Readonly<Record<string, string>>;
}

export interface AssetManifest {
  readonly schemaRevision: number;
  readonly assetVersion: AssetVersion;
  readonly paletteVersion: string;
  readonly manifestSha256?: string;
  readonly sourceCommit?: string;
  readonly project?: string;
  readonly palette?: AssetPaletteManifest;
  readonly atlases: readonly AssetAtlasManifest[];
  readonly animations: readonly AssetAnimationManifest[];
  readonly contentBindings: Readonly<Record<string, AssetFrameId>>;
  readonly runtimeBindings?: Readonly<Record<string, AssetContentBinding>>;
  readonly animationAliases?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly playerPaletteSwaps?: AssetPaletteSwapManifest;
  readonly biomes?: readonly string[];
  readonly counts?: Readonly<Record<string, number>>;
  readonly cache?: Readonly<Record<string, string | number>>;
  readonly constraints?: Readonly<Record<string, unknown>>;
  readonly deviations?: readonly string[];
}
