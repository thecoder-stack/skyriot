#!/usr/bin/env bash
# ============================================================================
#  SKYRIOT — one-shot Mac setup
#  Pushes the game to GitHub, builds the Android APK in the cloud, downloads it.
#  Usage (from inside the skyriot folder):   bash mac-setup.sh
# ============================================================================
set -e
REPO_NAME="${1:-skyriot}"
cyan() { printf "\033[36m%s\033[0m\n" "$1"; }
green() { printf "\033[32m%s\033[0m\n" "$1"; }

cyan "▶ 1/6  Checking tools (Homebrew, git, Node, GitHub CLI)…"
if ! command -v brew >/dev/null 2>&1; then
  cyan "Installing Homebrew (asks for your Mac password)…"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv)"
fi
command -v git  >/dev/null 2>&1 || brew install git
command -v node >/dev/null 2>&1 || brew install node
command -v gh   >/dev/null 2>&1 || brew install gh

cyan "▶ 2/6  Logging in to GitHub…"
if ! gh auth status >/dev/null 2>&1; then
  echo "Choose: GitHub.com → HTTPS → Yes (authenticate git) → Login with a web browser"
  gh auth login
fi
gh auth setup-git
GH_USER=$(gh api user -q .login)
green "Logged in as $GH_USER"

cyan "▶ 3/6  Preparing the git repo…"
git config --global user.name  >/dev/null 2>&1 || git config --global user.name "$GH_USER"
git config --global user.email >/dev/null 2>&1 || git config --global user.email "$GH_USER@users.noreply.github.com"
[ -d .git ] || git init -b main
git add -A
git commit -m "SKYRIOT update $(date '+%Y-%m-%d %H:%M')" >/dev/null 2>&1 || true

cyan "▶ 4/6  Pushing to github.com/$GH_USER/$REPO_NAME …"
if gh repo view "$GH_USER/$REPO_NAME" >/dev/null 2>&1; then
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$GH_USER/$REPO_NAME.git"
  git push -u origin main
else
  gh repo create "$REPO_NAME" --public --source=. --remote=origin --push \
    --description "SKYRIOT — neon jetpack brawl for 2–6 friends (web + Android)"
fi

cyan "▶ 5/6  Waiting for GitHub to build the APK (≈4–7 min)…"
SHA=$(git rev-parse HEAD); RUN_ID=""
for i in $(seq 1 40); do RUN_ID=$(gh run list --workflow android-apk.yml --commit "$SHA" --limit 1 --json databaseId -q ".[0].databaseId" 2>/dev/null); [ -n "$RUN_ID" ] && break; sleep 3; done
gh run watch "$RUN_ID" --exit-status

cyan "▶ 6/6  Downloading the APK and publishing a download link…"
rm -rf apk-download && gh run download "$RUN_ID" -n skyriot-apk -D apk-download
cp apk-download/app-debug.apk ./SKYRIOT.apk
TAG="v$(date '+%Y.%m.%d-%H%M')"
gh release create "$TAG" ./SKYRIOT.apk --title "SKYRIOT $TAG" --notes "Install on Android: download SKYRIOT.apk → open → allow 'Install unknown apps'." >/dev/null
green "✅ Done!"
green "   APK on your Mac:   $(pwd)/SKYRIOT.apk"
green "   Share with friends: https://github.com/$GH_USER/$REPO_NAME/releases/latest"
open "https://github.com/$GH_USER/$REPO_NAME/releases/latest" 2>/dev/null || true
