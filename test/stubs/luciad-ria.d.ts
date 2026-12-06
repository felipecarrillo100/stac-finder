// Used by test/docs.test.ts only where LuciadRIA is not installed (the GitHub workflow: LuciadRIA comes from a
// private registry, and stac-finder does not depend on it). The examples that import it are then checked for
// everything but LuciadRIA's own types; where it is installed they are checked in full.
declare module "@luciad/ria/*";
