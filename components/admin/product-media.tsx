"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { CldImage, CldUploadWidget, getCldVideoUrl } from "next-cloudinary";
import { ArrowLeft, ArrowRight, ImagePlus, Film, X } from "lucide-react";
import { Panel } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { addImages, coloursOf, moveImage, removeImage, setImageColour, setPrimaryImage, type FormState } from "@/lib/admin/product-form-model";
import { colourKey, isCloudinaryRef } from "@/lib/admin/product-utils";

const MAX_VIDEO_SECONDS = 6; // "5-second fabric video" with a little encoder slack

type Asset = { publicId: string; duration?: number };

/** Opens Cloudinary's signed upload widget (drag-and-drop, file picker, URL, camera). */
function UploadButton({
  kind,
  enabled,
  onAssets,
  onProblem,
  children,
}: {
  kind: "image" | "video";
  enabled: boolean;
  onAssets: (assets: Asset[]) => void;
  onProblem: (message: string) => void;
  children: React.ReactNode;
}) {
  if (!enabled) {
    return (
      <Button variant="outline" disabled title="Uploads need the Cloudinary environment variables (see .env.example)">
        {children}
      </Button>
    );
  }
  return (
    <CldUploadWidget
      signatureEndpoint="/admin/api/sign-upload"
      options={
        kind === "image"
          ? {
              multiple: true,
              maxFiles: 12,
              sources: ["local", "url", "camera"],
              resourceType: "image",
              clientAllowedFormats: ["jpg", "jpeg", "png", "webp", "avif"],
              maxFileSize: 12_000_000,
              folder: "factory-outlet/products",
              showPoweredBy: false,
            }
          : {
              multiple: false,
              maxFiles: 1,
              sources: ["local", "url"],
              resourceType: "video",
              clientAllowedFormats: ["mp4", "webm", "mov"],
              maxFileSize: 40_000_000,
              folder: "factory-outlet/fabric-videos",
              showPoweredBy: false,
            }
      }
      onSuccess={(result) => {
        const info = result?.info;
        if (info && typeof info === "object" && "public_id" in info) {
          onAssets([{ publicId: info.public_id, duration: typeof info.duration === "number" ? info.duration : undefined }]);
        }
      }}
      onError={() => onProblem("The upload didn't finish. Check your connection and try again.")}
    >
      {({ open }) => (
        <Button variant="outline" onClick={() => open()}>
          {children}
        </Button>
      )}
    </CldUploadWidget>
  );
}

/** Paste an existing Cloudinary public ID / URL (assets uploaded elsewhere, or when uploads aren't configured). */
function RefInput({ id, label, placeholder, onAdd }: { id: string; label: string; placeholder: string; onAdd: (ref: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();

  function submit() {
    const ref = value.trim();
    if (!ref) return;
    if (!isCloudinaryRef(ref)) {
      setError("Use a Cloudinary public ID (like products/navy-tee) or a res.cloudinary.com URL.");
      return;
    }
    onAdd(ref);
    setValue("");
    setError(undefined);
  }

  return (
    <div className="min-w-64 flex-1">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            setValue(e.target.value);
            setError(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // never submit the whole product form from here
              submit();
            }
          }}
          aria-invalid={!!error}
        />
        <Button variant="subtle" onClick={submit}>
          Add
        </Button>
      </div>
      <FieldError message={error} />
    </div>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-8 place-items-center border border-hairline hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

const videoSrc = (ref: string) => (/^https:\/\//i.test(ref) ? ref : getCldVideoUrl({ src: ref, width: 480, quality: "auto" }));

export function MediaSection({
  state,
  setState,
  uploadsEnabled,
  errors,
}: {
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  uploadsEnabled: boolean;
  errors: Record<string, string>;
}) {
  const [problem, setProblem] = useState<string>();
  const colours = coloursOf(state);
  const untagged = state.images.length > 0 ? colours.filter((c) => !state.images.some((i) => colourKey(i.colorName) === colourKey(c.name))) : [];

  return (
    <Panel title="Photos & fabric video" description="The first photo is the primary one. Tag a photo with a colour to show it when shoppers pick that colour; untagged photos are shown for every colour.">
      <div className="flex flex-wrap items-end gap-3">
        <UploadButton
          kind="image"
          enabled={uploadsEnabled}
          onProblem={setProblem}
          onAssets={(assets) => {
            setProblem(undefined);
            setState((s) => addImages(s, assets.map((a) => a.publicId)));
          }}
        >
          <ImagePlus aria-hidden /> Upload photos
        </UploadButton>
        <RefInput id="photo-ref" label="Or add by Cloudinary ID" placeholder="products/navy-tee-front" onAdd={(ref) => setState((s) => addImages(s, [ref]))} />
      </div>
      {!uploadsEnabled && (
        <p className="mt-2 text-xs text-muted">Uploading from your computer is off: set CLOUDINARY_API_SECRET, NEXT_PUBLIC_CLOUDINARY_API_KEY and NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME. You can still add photos that already live in Cloudinary by ID.</p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-sale">
          {problem}
        </p>
      )}
      {errors.images && <FieldError message={errors.images} />}

      {state.images.length === 0 ? (
        <p className="mt-4 border border-dashed border-hairline px-4 py-10 text-center text-sm text-muted">No photos yet. Products without photos look unfinished on the storefront.</p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {state.images.map((img, i) => (
            <li key={img.key} className="border border-hairline">
              <div className="relative aspect-4/5 bg-surface">
                <CldImage src={img.url} alt={`Photo ${i + 1}`} fill sizes="200px" className="object-cover" />
                {img.isPrimary && <Badge className="absolute left-2 top-2">Primary</Badge>}
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => setState((s) => removeImage(s, img.key))}
                  className="absolute right-2 top-2 grid size-7 place-items-center bg-white text-ink hover:bg-ink hover:text-white"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <div className="space-y-2 p-2">
                <Select
                  aria-label={`Colour shown with photo ${i + 1}`}
                  value={img.colorName}
                  onChange={(e) => setState((s) => setImageColour(s, img.key, e.target.value))}
                  aria-invalid={!!errors[`images.${i}.colorName`]}
                  className="h-9 px-2 text-xs"
                >
                  <option value="">All colours</option>
                  {colours.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <div className="flex items-center justify-between gap-1">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium">
                    <input type="radio" name="primary-photo" checked={img.isPrimary} onChange={() => setState((s) => setPrimaryImage(s, img.key))} className="accent-ink" />
                    Primary
                  </label>
                  <span className="flex gap-1">
                    <IconButton label={`Move photo ${i + 1} earlier`} disabled={i === 0} onClick={() => setState((s) => moveImage(s, img.key, -1))}>
                      <ArrowLeft className="size-4" aria-hidden />
                    </IconButton>
                    <IconButton label={`Move photo ${i + 1} later`} disabled={i === state.images.length - 1} onClick={() => setState((s) => moveImage(s, img.key, 1))}>
                      <ArrowRight className="size-4" aria-hidden />
                    </IconButton>
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {untagged.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          No photo is tagged for {untagged.map((c) => c.name).join(", ")} — shoppers who pick {untagged.length === 1 ? "that colour" : "those colours"} will see the untagged photos.
        </p>
      )}

      <div className="mt-8 border-t border-hairline pt-6">
        <h3 className="text-xs font-bold uppercase tracking-wide">Fabric video</h3>
        <p className="mt-1 text-xs text-muted">A silent clip of about 5 seconds that loops in the product gallery. MP4, WebM or MOV.</p>
        {state.fabricVideoUrl ? (
          <div className="mt-3 flex flex-wrap items-start gap-4">
            <video src={videoSrc(state.fabricVideoUrl)} muted loop playsInline controls preload="metadata" aria-label="Fabric video preview" className="h-44 border border-hairline bg-surface" />
            <div className="space-y-2 text-sm">
              <p className="break-all font-mono text-xs text-muted">{state.fabricVideoUrl}</p>
              <Button variant="outline" size="sm" onClick={() => setState((s) => ({ ...s, fabricVideoUrl: "" }))}>
                <X aria-hidden /> Remove video
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <UploadButton
              kind="video"
              enabled={uploadsEnabled}
              onProblem={setProblem}
              onAssets={([asset]) => {
                if (!asset) return;
                if (asset.duration !== undefined && asset.duration > MAX_VIDEO_SECONDS) {
                  setProblem(`That clip is ${asset.duration.toFixed(1)} s long. Fabric videos should be about 5 seconds — please trim it and upload again.`);
                  return;
                }
                setProblem(undefined);
                setState((s) => ({ ...s, fabricVideoUrl: asset.publicId }));
              }}
            >
              <Film aria-hidden /> Upload video
            </UploadButton>
            <RefInput id="video-ref" label="Or add by Cloudinary ID" placeholder="factory-outlet/fabric-videos/navy-tee" onAdd={(ref) => setState((s) => ({ ...s, fabricVideoUrl: ref }))} />
          </div>
        )}
        <FieldError message={errors.fabricVideoUrl} />
      </div>
    </Panel>
  );
}
