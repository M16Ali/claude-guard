#!/usr/bin/env bash
# claude-guard: one-shot installer.
#
# Registers marketplaces, installs claude-hud + ECC + claude-guard, and
# installs the T3 Code desktop app when a supported package manager exists.
# Safe to re-run — every step is idempotent.
#
#   curl -fsSL https://raw.githubusercontent.com/M16Ali/claude-guard/main/install.sh | bash

set -euo pipefail

CYAN='\033[36m'; GREEN='\033[32m'; YELLOW='\033[33m'; RED='\033[31m'; RESET='\033[0m'
step() { printf "${CYAN}➜${RESET} %s\n" "$1"; }
ok()   { printf "${GREEN}✔${RESET} %s\n" "$1"; }
warn() { printf "${YELLOW}⚠${RESET} %s\n" "$1"; }
fail() { printf "${RED}✘${RESET} %s\n" "$1" >&2; exit 1; }

command -v claude >/dev/null 2>&1 || fail "Claude Code CLI not found. Install from https://claude.com/product/claude-code first."
command -v node   >/dev/null 2>&1 || fail "Node.js not found. Install Node 18+ from https://nodejs.org first."

CLAUDE_VERSION=$(claude --version 2>/dev/null | head -1)
step "Detected: ${CLAUDE_VERSION:-claude}, node $(node --version)"

# --- Marketplaces --------------------------------------------------------
add_marketplace() {
  local repo="$1"
  local label="$2"
  if claude plugin marketplace list 2>/dev/null | grep -q "$label"; then
    ok "marketplace already registered: $label"
  else
    step "registering marketplace: $repo"
    claude plugin marketplace add "$repo" >/dev/null 2>&1 || fail "could not register $repo"
    ok "registered: $label"
  fi
}

add_marketplace "jarrodwatts/claude-hud" "claude-hud"
add_marketplace "affaan-m/ECC"           "ecc"
add_marketplace "m16ali/claude-guard"    "claude-guard"

# --- Plugins -------------------------------------------------------------
install_plugin() {
  local id="$1"
  if claude plugin list 2>/dev/null | grep -q "$id"; then
    ok "already installed: $id"
  else
    step "installing plugin: $id"
    claude plugin install "$id" >/dev/null 2>&1 || fail "could not install $id"
    ok "installed: $id"
  fi
}

install_plugin "claude-hud@claude-hud"
install_plugin "ecc@ecc"
install_plugin "claude-guard@claude-guard"

# --- T3 Code (native desktop app) ---------------------------------------
install_t3code() {
  if [ -d "/Applications/T3 Code (Alpha).app" ] || command -v t3 >/dev/null 2>&1; then
    ok "T3 Code already installed"
    return
  fi
  case "$(uname -s)" in
    Darwin)
      if command -v brew >/dev/null 2>&1; then
        step "installing T3 Code via Homebrew"
        brew install --cask t3-code >/dev/null 2>&1 && ok "installed T3 Code" || warn "brew install failed; run 'brew install --cask t3-code' manually"
      else
        warn "Homebrew not found. Install T3 Code manually: brew install --cask t3-code (after installing brew) or download from https://t3.codes"
      fi
      ;;
    Linux)
      if command -v yay >/dev/null 2>&1; then
        step "installing T3 Code via yay (Arch AUR)"
        yay -S --noconfirm t3code-bin >/dev/null 2>&1 && ok "installed T3 Code" || warn "yay install failed; try 'npx t3@latest' or download from https://t3.codes"
      else
        warn "T3 Code has no official Linux .deb/.rpm. Run 'npx t3@latest' when you want the server, or download from https://t3.codes"
      fi
      ;;
    MINGW*|MSYS*|CYGWIN*)
      if command -v winget >/dev/null 2>&1; then
        step "installing T3 Code via winget"
        winget install T3Tools.T3Code >/dev/null 2>&1 && ok "installed T3 Code" || warn "winget install failed; run 'winget install T3Tools.T3Code' manually"
      else
        warn "winget not found. Download T3 Code from https://t3.codes"
      fi
      ;;
    *)
      warn "Unknown OS. Skipping T3 Code — download from https://t3.codes"
      ;;
  esac
}
install_t3code

# --- Finish --------------------------------------------------------------
cat <<EOF

${GREEN}✔ claude-guard installation complete.${RESET}

Next step: start a Claude Code session so the SessionStart bootstrap runs:

    ${CYAN}claude${RESET}

On first launch, claude-guard will:
  • auto-configure claude-hud's statusline (no manual /claude-hud:setup needed)
  • wrap it to tee usage into .claude/context/.usage.json
  • schedule the idle-research daemon (every 15 min)

If the HUD ever goes blank, you'll see a yellow warning above the fallback
line telling you to run /claude-hud:setup — that's the recovery command.

Config knobs (env vars in ~/.claude/settings.json under "env"):
  CLAUDE_GUARD_TH_5H     block threshold for the 5-hour window  (default 90)
  CLAUDE_GUARD_TH_7D     block threshold for the 7-day  window  (default 90)
  CLAUDE_GUARD_IDLE_5H   run idle daemon when 5h below this %   (default 40)
  CLAUDE_GUARD_IDLE_7D   run idle daemon when 7d below this %   (default 60)

Slash commands: /guard-status, /guard-queue <task>, /guard-resume
EOF
