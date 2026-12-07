#!/bin/bash
# ==============================================================================
# Script Name : hscan
# Description : Hardcoding Scanner & Replacer CLI Tool
# Usage       : ./bin/hscan <scan|repl> [src_dir] [trg_dir] [-d]
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
CONFIG_FILE="${BASE_DIR}/config/hardcode_scan.conf"

ACTION=""
CLI_SRC_DIR=""
CLI_TRG_DIR=""
DEBUG_FLAG=0

usage() {
    echo "Usage: $0 <scan|repl> [src_dir] [trg_dir] [-d]"
    echo "  Actions:"
    echo "    scan (s) : Run 1-stage scan"
    echo "    repl (r) : Run 2-stage replace with latest report"
    echo "  Parameters:"
    echo "    src_dir  : Source directory path"
    echo "    trg_dir  : Target directory path for replace"
    echo "  Options:"
    echo "    -d       : Enable DEBUG logging mode (Overrides config)"
    exit 1
}

if [ $# -lt 1 ]; then usage; fi

ACTION="$1"
shift

POSITIONAL_ARGS=()
while [[ $# -gt 0 ]]; do
    case "$1" in
        -d|--debug)
            DEBUG_FLAG=1
            shift
            ;;
        -h|--help)
            usage
            ;;
        *)
            POSITIONAL_ARGS+=("$1")
            shift
            ;;
    esac
done

if [ ${#POSITIONAL_ARGS[@]} -gt 0 ]; then CLI_SRC_DIR="${POSITIONAL_ARGS[0]}"; fi
if [ ${#POSITIONAL_ARGS[@]} -gt 1 ]; then CLI_TRG_DIR="${POSITIONAL_ARGS[1]}"; fi

CFG_SRC_DIR=""
CFG_TRG_DIR=""
if [ -f "$CONFIG_FILE" ]; then
    CFG_SRC_DIR=$(grep -E "^SRC_DIR=" "$CONFIG_FILE" | cut -d'=' -f2- | tr -d '"' | tr -d "'")
    CFG_TRG_DIR=$(grep -E "^TRG_DIR=" "$CONFIG_FILE" | cut -d'=' -f2- | tr -d '"' | tr -d "'")
fi

if [ -n "$CLI_SRC_DIR" ]; then
    TARGET_DIR="$CLI_SRC_DIR"
elif [ -n "$CFG_SRC_DIR" ]; then
    [[ "$CFG_SRC_DIR" == ./* ]] && TARGET_DIR="${BASE_DIR}/${CFG_SRC_DIR#./}" || TARGET_DIR="$CFG_SRC_DIR"
else
    echo "[ERROR] 소스 디렉터리 경로를 찾을 수 없습니다."
    exit 1
fi

if [ -n "$CLI_TRG_DIR" ]; then
    DST_DIR="$CLI_TRG_DIR"
elif [ -n "$CFG_TRG_DIR" ]; then
    [[ "$CFG_TRG_DIR" == ./* ]] && DST_DIR="${BASE_DIR}/${CFG_TRG_DIR#./}" || DST_DIR="$CFG_TRG_DIR"
else
    if [[ "$ACTION" == "repl" || "$ACTION" == "r" ]]; then
        echo "[ERROR] 타깃(치환 결과) 디렉터리 경로를 찾을 수 없습니다."
        exit 1
    fi
fi

if [ "$DEBUG_FLAG" -eq 1 ]; then
    export LOG_LEVEL="DEBUG"
    export DEBUG_MODE="1"
    echo "[HSCAN] Debug mode enabled (-d)"
fi

case "$ACTION" in
    scan|s)
        echo "[HSCAN] Starting Scan Process..."
        echo "[HSCAN] Target Dir : $TARGET_DIR"
        "${SCRIPT_DIR}/01_scan_hardcode.sh" "$TARGET_DIR"
        ;;
    repl|r)
        echo "[HSCAN] Starting Replace Process..."
        echo "[HSCAN] Source Dir : $TARGET_DIR"
        echo "[HSCAN] Target Dir : $DST_DIR"
        LATEST_REPORT=$(ls -t "${BASE_DIR}/logs"/hardcode_scan_report_*.txt 2>/dev/null | head -n 1)
        
        if [ -z "$LATEST_REPORT" ]; then
            echo "[ERROR] No scan report found in logs/ directory."
            exit 1
        fi
        
        echo "[HSCAN] Report File: $LATEST_REPORT"
        "${SCRIPT_DIR}/02_replace_hardcode.sh" "$TARGET_DIR" "$DST_DIR" "$LATEST_REPORT"
        ;;
    *)
        echo "[ERROR] Unknown action: $ACTION"
        usage
        ;;
esac

exit $?
