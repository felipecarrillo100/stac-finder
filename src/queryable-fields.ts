/**
 * The type of a queryable that a server gives only as a `$ref` to a STAC extension's schema (Earth Search serves
 * `{"$ref": "https://stac-extensions.github.io/eo/v1.0.0/schema.json#/definitions/fields/properties/eo:cloud_cover"}`
 * and nothing else). Read from a short table of fields whose type the extension itself fixes, so that no request is
 * made for the schema. Added in 1.3.0.
 */

/** The JSON Schema type of the extension fields a catalog is most often filtered by. Type only: a range is the server's to give. */
const EXTENSION_FIELD_TYPES: Readonly<Record<string, string>> = {
    "eo:cloud_cover": "number",
    "eo:snow_cover": "number",
    "view:off_nadir": "number",
    "view:incidence_angle": "number",
    "view:azimuth": "number",
    "view:sun_azimuth": "number",
    "view:sun_elevation": "number",
    "proj:code": "string",
};

/**
 * The type of a queryable that is a `$ref` into the schema of a STAC extension (`https://stac-extensions.github.io/`),
 * from the field its fragment names; `undefined` for anything else, and for a field not in the table.
 *
 * @param property One property of a queryables document.
 */
export function refType(property: Record<string, unknown>): string | undefined {
    const ref = property.$ref;
    if (typeof ref !== "string" || !ref.startsWith("https://stac-extensions.github.io/")) return undefined;
    const field = decodeURIComponent(ref.split("#")[1]?.split("/").pop() ?? "");
    return Object.hasOwn(EXTENSION_FIELD_TYPES, field) ? EXTENSION_FIELD_TYPES[field] : undefined;
}

/** The fields of the table, for the tests. @internal */
export const REF_TYPED_FIELDS: readonly string[] = Object.keys(EXTENSION_FIELD_TYPES);
