# Frontend Migration Scripts

This directory contains scripts to assist in migrating the frontend to the new architecture following the Frontend Playbook.

## Scripts Overview

| Script | Description |
| ------ | ----------- |
| `run-migration.sh` | Orchestrates the entire migration process, running all steps in sequence |
| `create-feature.sh` | Scaffolds a new feature with the proper directory structure |
| `migrate-feature.sh` | Migrates an existing feature from components to the new structure |
| `migrate-ui-component.sh` | Migrates a single UI component to the shared UI directory |
| `update-imports.sh` | Updates import paths across the codebase to use the new structure |
| `generate-api-client.sh` | Generates TypeScript client from OpenAPI schema |

## Usage

### Running the Complete Migration

```bash
./scripts/run-migration.sh
```

This will run all migration steps in sequence, creating directories, updating imports, migrating features, and checking for type errors.

### Creating a New Feature

```bash
./scripts/create-feature.sh <feature-name>
```

Example:
```bash
./scripts/create-feature.sh billing
```

This creates a new feature with the proper directory structure:
```
src/features/billing/
├── api/
├── models/
├── hooks/
├── context/
├── components/
└── lib/
```

### Migrating an Existing Feature

```bash
./scripts/migrate-feature.sh <feature-name> <source-directory>
```

Example:
```bash
./scripts/migrate-feature.sh studio src/components/studio
```

This migrates an existing feature from the old structure to the new one.

### Migrating a UI Component

```bash
./scripts/migrate-ui-component.sh <component-name>
```

Example:
```bash
./scripts/migrate-ui-component.sh button
```

This migrates a UI component from `src/components/ui/` to `src/shared/ui/`.

### Updating Imports

```bash
./scripts/update-imports.sh
```

This updates import paths across the codebase to use the new structure.

### Generating API Client

```bash
./scripts/generate-api-client.sh
```

This generates a TypeScript client from the OpenAPI schema in `../docs/openapi.json`.

## Migration Process

1. Run `./scripts/run-migration.sh` to perform the automated parts of the migration
2. Check `typescript-errors.log` for any type errors that need to be fixed
3. Complete the migration of any features that were only scaffolded
4. Update `MIGRATION_STATUS.md` with your progress

## Notes

- Some parts of the migration require manual intervention, such as:
  - Moving business logic from pages to hooks
  - Updating page components to use the new feature structure
  - Creating proper models with Zod schemas
  - Setting up API functions and React Query hooks

- The migration is designed to be incremental, so you can migrate one feature at a time

- Always run type checking and lint after making changes to ensure everything is working correctly
