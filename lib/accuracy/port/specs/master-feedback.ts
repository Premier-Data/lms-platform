// Patches that route master-correction confirmations and feedback through the catalogs.
import type { Patch } from "../spec";

export const compareFeedbackPatches: Patch[] = [
  {
    "id": "P-mf1",
    "find": "    const confirmed = window.confirm(\n      `Correcting this master updates all ${siblings.count} check` +\n        `${siblings.count === 1 ? \"\" : \"s\"} of \"${fileName}\"` +\n        (others > 0\n          ? ` and re-grades ${others} other analyst check${\n              others === 1 ? \"\" : \"s\"\n            } (${siblings.analysts.join(\", \")}).`\n          : \".\") +\n        `\\n\\nContinue?`\n    );",
    "replace": "    const confirmed = window.confirm(tx(\"CompareClient.correcting_master_confirm\", { count: siblings.count, file: fileName, others, analysts: siblings.analysts.join(\", \") }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf2",
    "find": "      setMasterSaveMsg(\n        `Saved. Master corrected across ${res.updated} check` +\n          `${res.updated === 1 ? \"\" : \"s\"}` +\n          (res.analysts.length ? ` (${res.analysts.join(\", \")}).` : \".\") +\n          (res.failed > 0 ? ` ${res.failed} could not be updated.` : \"\")\n      );",
    "replace": "      setMasterSaveMsg(tx(\"CompareClient.saved_master_corrected\", { updated: res.updated, analysts: res.analysts.join(\", \"), hasAnalysts: res.analysts.length, failed: res.failed }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf3",
    "find": "          applyToSiblings = window.confirm(\n            `You edited the master. Apply it to the ${existing} existing ` +\n              `check${existing === 1 ? \"\" : \"s\"} of \"${master.name}\" too and ` +\n              `re-grade them?\\n\\nOK = update them as well. Cancel = only save ` +\n              `this new check.`\n          );",
    "replace": "          applyToSiblings = window.confirm(tx(\"CompareClient.master_edit_apply_existing\", { existing, name: master.name }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf4",
    "find": "          applyToSiblings = window.confirm(\n            `You edited the master. Apply it to all ${others + 1} checks of ` +\n              `\"${master.name}\" (re-grading ${others} other check` +\n              `${others === 1 ? \"\" : \"s\"})?\\n\\nOK = update them all. Cancel = ` +\n              `update only this check.`\n          );",
    "replace": "          applyToSiblings = window.confirm(tx(\"CompareClient.master_edit_apply_all\", { total: others + 1, others, name: master.name }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf5",
    "find": "    const confirmed = window.confirm(\n      `Override the master for \"${fileName}\" with this file?\\n\\n` +\n        `This replaces the master on all ${siblings.count} check` +\n        `${siblings.count === 1 ? \"\" : \"s\"}` +\n        (others > 0\n          ? ` and re-grades ${others} other analyst check${\n              others === 1 ? \"\" : \"s\"\n            } (${siblings.analysts.join(\", \")}).`\n          : \".\") +\n        `\\n\\nNo new check is created. Continue?`\n    );",
    "replace": "    const confirmed = window.confirm(tx(\"CompareClient.master_override_confirm\", { count: siblings.count, file: fileName, others, analysts: siblings.analysts.join(\", \") }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf8",
    "find": "      setMasterSaveMsg(\n        `Master overridden across ${res.updated} check` +\n          `${res.updated === 1 ? \"\" : \"s\"}` +\n          (res.analysts.length ? ` (${res.analysts.join(\", \")}).` : \".\") +\n          (res.failed > 0 ? ` ${res.failed} could not be updated.` : \"\")\n      );",
    "replace": "      setMasterSaveMsg(tx(\"CompareClient.master_overridden_feedback\", { updated: res.updated, analysts: res.analysts.join(\", \"), hasAnalysts: res.analysts.length, failed: res.failed }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  }
];

export const disputesFeedbackPatches: Patch[] = [
  {
    "id": "P-mf6",
    "find": "        const confirmed = window.confirm(\n            `Correcting this master updates all ${siblings.count} check` +\n                `${siblings.count === 1 ? \"\" : \"s\"} of \"${fileName}\"` +\n                (others > 0\n                    ? ` and re-grades ${others} other analyst check${\n                          others === 1 ? \"\" : \"s\"\n                      } (${siblings.analysts.join(\", \")}).`\n                    : \".\") +\n                `\\n\\nContinue?`\n        );",
    "replace": "        const confirmed = window.confirm(tx(\"DisputesClient.correcting_master_confirm\", { count: siblings.count, file: fileName, others, analysts: siblings.analysts.join(\", \") }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  },
  {
    "id": "P-mf7",
    "find": "            setSaveMsg(\n                `Saved. Master corrected across ${res.updated} check` +\n                    `${res.updated === 1 ? \"\" : \"s\"}` +\n                    (res.analysts.length\n                        ? ` (${res.analysts.join(\", \")}).`\n                        : \".\") +\n                    (res.failed > 0\n                        ? ` ${res.failed} could not be updated.`\n                        : \"\")\n            );",
    "replace": "            setSaveMsg(tx(\"DisputesClient.saved_master_corrected\", { updated: res.updated, analysts: res.analysts.join(\", \"), hasAnalysts: res.analysts.length, failed: res.failed }));",
    "reason": "Feedback text goes through the en and vi catalogs."
  }
];
