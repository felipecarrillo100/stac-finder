import {useState} from "react";
import {Box, Button, Chip, CircularProgress, Divider, IconButton, Link, Stack, Tooltip, Typography} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import LockIcon from "@mui/icons-material/Lock";
import MapIcon from "@mui/icons-material/Map";
import {
    assetBands, describeAssets, nameBands, probeAssetSize, serviceLinks,
    type AssetCrs, type AssetDescription, type ServiceDescription, type StacCollectionJson, type StacItemJson,
} from "stac-finder";
import {formatOf} from "../formats.js";
import {commandOfAsset, commandOfService, WHOLE_FILE_LIMIT, type LayerCommand} from "../map/adapters.js";
import {layers, useLayers} from "../state/layers.js";

type Holder = StacItemJson | StacCollectionJson;

const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} kB` : `${n} B`);

/** The coordinate reference as the catalog states it, in words. */
function crsText(crs: AssetCrs): string {
    if (crs.code) return `${crs.code} (stated on the ${crs.source})`;
    if (crs.wkt2) return `no code, WKT given on the ${crs.source}`;
    if (crs.projjson) return `no code, PROJJSON given on the ${crs.source}`;
    if (crs.noCode) return "the catalog says it has no code";
    return "not stated: only the file says";
}

/** What the asset contains, in a line. */
function contentText(a: AssetDescription): string | null {
    const c = a.content;
    if (!c) return null;
    if (c.type === "raster") return c.bands.length ? `${c.bands.length} band${c.bands.length > 1 ? "s" : ""}${c.bands[0].dataType ? `, ${c.bands[0].dataType}` : ""}` : null;
    if (c.type === "datacube") return `${c.variables.length} variable${c.variables.length === 1 ? "" : "s"} over ${c.dimensions.map((d) => d.name).join(" × ") || "no declared dimensions"}`;
    if (c.type === "table") return `${c.columns.length} columns${c.geometryColumn ? `, geometry in "${c.geometryColumn}"` : ""}${c.rowCount !== undefined ? `, ${c.rowCount.toLocaleString()} rows` : ""}`;
    return `${c.count !== undefined ? `${c.count.toLocaleString()} points` : "points"}${c.pointType ? `, ${c.pointType}` : ""}`;
}

const REASON: Record<string, string> = {
    "access.requester-pays": "Requester-pays storage", "access.no-http-url": "No https URL", "access.mixed-content": "http on an https page",
    "access.authentication-required": "Sign-in needed",
};

/** The button that adds a layer, or the layer's state once it is added. */
function AddToMap({command, from}: { command: LayerCommand; from: string }) {
    const list = useLayers();
    const added = layers.find(command) && list.find((l) => l.id === layers.find(command)!.id);
    if (added?.status === "loading") return <Chip icon={<CircularProgress size={12}/>} label="Adding…" variant="outlined"/>;
    if (added?.status === "failed") return <Tooltip title={added.error ?? ""}><Chip color="error" variant="outlined" label="Could not be shown" onDelete={() => layers.remove(added.id)}/></Tooltip>;
    if (added) return <Chip color="success" variant="outlined" icon={<MapIcon/>} label="On the map" onDelete={() => layers.remove(added.id)}/>;
    return <Button size="small" variant="outlined" startIcon={<MapIcon fontSize="small"/>} onClick={() => void layers.add(command, from)}>Show on map</Button>;
}

function AssetRow({a, from, bands}: { a: AssetDescription; from: string; bands?: { name: string; role?: string; aliases: string[] }[] }) {
    // The size the server gives when the catalog gives none: asked for on demand, one HEAD request.
    const [probed, setProbed] = useState<AssetDescription["size"] | "asking" | "unknown" | null>(null);
    const size = a.size ?? (probed && typeof probed === "object" ? probed : undefined);
    const withSize = size ? {...a, size} : a;
    const data = a.kind !== "image" && a.kind !== "document" && a.kind !== "item-index" && a.kind !== "service";
    const shown = data ? commandOfAsset(withSize) : null;
    const open = a.access.readable === "yes";
    const reachable = open || a.access.readable === "signed";
    const content = contentText(a);
    const ask = async () => {
        setProbed("asking");
        setProbed(await probeAssetSize(a) ?? "unknown");
    };
    return (
        <Box>
            <Box sx={{display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap"}}>
                <Typography variant="body2" sx={{fontWeight: 600, fontFamily: "JetBrains Mono, monospace", fontSize: 12, wordBreak: "break-all"}}>{a.key}</Typography>
                <Tooltip title={`${a.mediaType ?? "no media type"}${a.mediaTypeInferred ? " (from the file name: the asset declares none)" : ""}`}>
                    <Chip label={formatOf(a.mediaType)} color="primary" variant="outlined" sx={a.mediaTypeInferred ? {borderStyle: "dashed"} : undefined}/></Tooltip>
                {a.archive?.holds && <Tooltip title={a.archive.holds}><Chip label={`holds ${formatOf(a.archive.holds)}`} variant="outlined"/></Tooltip>}
                {a.roles.map((r) => <Chip key={r} label={r} variant="outlined"/>)}
            </Box>
            {a.title && <Typography variant="caption" color="text.secondary" component="div">{a.title}</Typography>}
            {data && <Typography variant="caption" component="div" sx={{mt: 0.25}}>
                <strong>Size:</strong> {size ? `${bytes(size.bytes)}${size.source === "content-length" ? " (asked from the server)" : ""}`
                    : probed === "asking" ? "asking…" : probed === "unknown" ? "the server does not say"
                        : <>not in the catalog{reachable && <> · <Link component="button" variant="caption" onClick={() => void ask()}>ask the server</Link></>}</>}
                {" · "}<strong>Reference:</strong> {crsText(a.crs)}
            </Typography>}
            {content && <Typography variant="caption" component="div"><strong>Contains:</strong> {content}</Typography>}
            {!!bands?.length && <Typography variant="caption" component="div">
                <strong>Bands:</strong> {bands.map((b) => `${b.name}${b.role && b.role !== b.name ? ` = ${b.role}` : ""}${b.aliases.length ? ` (${b.aliases.join(", ")})` : ""}`).join(" · ")}</Typography>}
            <Box sx={{display: "flex", alignItems: "center", gap: 1, mt: 0.5, flexWrap: "wrap"}}>
                <Tooltip title={a.access.reason ? `${REASON[a.access.reason.code] ?? a.access.reason.code}${a.access.reason.params ? `: ${JSON.stringify(a.access.reason.params)}` : ""}`
                    : a.access.readable === "signed" ? `Needs a token, added when read (${a.access.signer ?? "a signer"})` : "Open access"}>
                    <Chip icon={open ? <LockOpenIcon/> : <LockIcon/>} color={open ? "success" : "warning"} variant="outlined"
                        label={open ? "Open" : a.access.readable === "signed" ? "Token needed" : REASON[a.access.reason?.code ?? ""] ?? a.access.readable}/>
                </Tooltip>
                <IconButton size="small" aria-label={`Copy URL of ${a.key}`} onClick={() => void navigator.clipboard.writeText(a.href)}><ContentCopyIcon fontSize="inherit"/></IconButton>
                <Link href={a.href} target="_blank" rel="noreferrer" variant="caption">Open</Link>
                {shown && "type" in shown && <AddToMap command={shown} from={from}/>}
            </Box>
            {/* Formats that need a reader of their own are said once, above the list, not on every row. */}
            {shown && "reason" in shown && !NEEDS_READER.includes(a.kind) && <Typography variant="caption" color="text.secondary" component="div" sx={{mt: 0.25}}>Not shown here: {shown.reason}</Typography>}
            {shown && "type" in shown && !size && <Typography variant="caption" color="text.secondary" component="div" sx={{mt: 0.25}}>
                Loaded whole: fine up to {Math.floor(WHOLE_FILE_LIMIT / 1048576)} MB. The catalog does not give its size.</Typography>}
        </Box>
    );
}

/** Kinds LuciadRIA has no reader for built in: rasters (ria-geotiff reads COGs), datacubes, point clouds, 3D. */
const NEEDS_READER: AssetDescription["kind"][] = ["raster", "datacube", "point-cloud", "3d"];

const GROUPS: [string, AssetDescription["kind"][]][] = [
    ["Data", ["raster", "datacube", "vector", "point-cloud", "3d", "archive", "unknown"]],
    ["Index of the items", ["item-index"]],
    ["Previews", ["image"]],
    ["Metadata and documents", ["document"]],
];

/** The assets of an item or a collection, as stac-finder describes them (describeAssets). */
export function AssetsTab({holder, collection}: { holder: Holder; collection?: StacCollectionJson }) {
    const described = describeAssets(holder, collection ? {collection} : {});
    const item = (holder as { type?: string }).type === "Feature" ? holder as StacItemJson : undefined;
    // Band names, roles and aliases by the naming rule, for the rasters of an item.
    const names = new Map(item ? nameBands(described.filter((a) => a.kind === "raster").map((a) => ({key: a.key, bands: assetBands(item.assets[a.key], item)})), {itemId: item.id})
        .map((a) => [a.key, a.bands]) : []);
    if (!described.length) return <Typography variant="body2" color="text.secondary">No assets.</Typography>;
    return (
        <Stack spacing={2}>{GROUPS.map(([label, kinds]) => {
            const list = described.filter((a) => kinds.includes(a.kind));
            return list.length ? (
                <Box key={label}>
                    <Typography variant="overline" color="text.secondary">{label} · {list.length}</Typography>
                    {label === "Data" && list.some((a) => NEEDS_READER.includes(a.kind)) && <Typography variant="caption" color="text.secondary" component="div" sx={{mb: 1}}>
                        This explorer finds data. On the map it shows map services and the files LuciadRIA reads itself (GeoJSON, KML, GML);
                        rasters, datacubes and point clouds need a reader of their own, such as ria-geotiff for Cloud Optimized GeoTIFF.</Typography>}
                    <Stack spacing={1} divider={<Divider flexItem/>}>{list.map((a) => <AssetRow key={a.key} a={a} from={holder.id} bands={names.get(a.key)}/>)}</Stack>
                </Box>
            ) : null;
        })}</Stack>
    );
}

function ServiceRow({s, from}: { s: ServiceDescription; from: string }) {
    const shown = commandOfService(s);
    return (
        <Box>
            <Box sx={{display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap"}}>
                <Chip label={s.kind.toUpperCase()} color="primary" variant="outlined"/>
                <Typography variant="body2" sx={{fontWeight: 600}}>{s.title ?? (s.key ?? "Service")}</Typography>
                <Chip label={s.from === "link" ? "link" : `asset ${s.key}`} variant="outlined"/>
                {s.tiles && s.kind === "xyz" && <Chip label={`${s.tiles} tiles`} variant="outlined"/>}
            </Box>
            {!!s.layers?.length && <Typography variant="caption" component="div"><strong>Layers:</strong> {s.layers.join(", ")}{s.styles?.length ? ` · styles ${s.styles.join(", ")}` : ""}</Typography>}
            <Typography variant="caption" color="text.secondary" component="div" sx={{wordBreak: "break-all", fontFamily: "JetBrains Mono, monospace", fontSize: 10.5}}>{s.href}</Typography>
            <Box sx={{display: "flex", alignItems: "center", gap: 1, mt: 0.5}}>
                <IconButton size="small" aria-label="Copy the service URL" onClick={() => void navigator.clipboard.writeText(s.href)}><ContentCopyIcon fontSize="inherit"/></IconButton>
                {"type" in shown ? <AddToMap command={shown} from={from}/> : <Typography variant="caption" color="text.secondary">Not shown here: {shown.reason}</Typography>}
            </Box>
        </Box>
    );
}

/** The map services an item or a collection points to (serviceLinks). */
export function ServicesTab({holder}: { holder: Holder }) {
    const services = serviceLinks(holder);
    if (!services.length) return <Typography variant="body2" color="text.secondary">No map service.</Typography>;
    return <Stack spacing={1.5} divider={<Divider flexItem/>}>{services.map((s, i) => <ServiceRow key={i} s={s} from={holder.id}/>)}</Stack>;
}

/** How many map services a document points to (for the tab's label). */
export const serviceCount = (holder: Holder) => serviceLinks(holder).length;
