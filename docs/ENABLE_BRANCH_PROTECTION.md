# How to Enable Branch Protection

This guide shows how to set up GitHub branch protection to prevent type errors from being merged.

## Step-by-Step Setup

### 1. Go to Repository Settings
1. Navigate to your repository on GitHub
2. Click the **Settings** tab
3. In the left sidebar, click **Branches**

### 2. Add Branch Protection Rule
1. Click **Add rule**
2. In "Branch name pattern", enter: `main`

### 3. Configure Protection Settings

Check these boxes:

- ✅ **Require a pull request before merging**
- ✅ **Require status checks to pass before merging**
  - Click **Search for status checks**
  - Type "mypy" and select **"Type Check (mypy)"**
  - This will appear after your first PR runs
- ✅ **Require branches to be up to date before merging**

Optional but recommended:
- ✅ **Include administrators** (prevents accidental direct pushes)
- ✅ **Do not allow bypassing the above settings**

### 4. Save
Click **Create** or **Save changes**

## What This Does

- **Every PR** will run mypy automatically
- **If mypy fails**, the PR cannot be merged
- **Undefined variables**, import errors, and all type errors will block merging
- **No broken code** can enter the main branch

## For Developers

Before creating a PR:
```bash
cd backend
make mypy  # Must pass with no errors
```

## First Time Setup

The status check "Type Check (mypy)" will only appear after:
1. You create your first PR with the new workflow
2. The workflow runs at least once

So you may need to:
1. Create the rule without the status check first
2. Make a test PR
3. Edit the rule to add the status check requirement
