#!/usr/bin/env python3
"""Build the native Money Tracker Shortcuts and sign them with macOS Shortcuts."""

from __future__ import annotations

import plistlib
import subprocess
import sys
import uuid
from pathlib import Path


ENDPOINT = "https://bwtoyxxwwmsaoaitihqj.supabase.co/functions/v1/ingest-shortcut-capture"
TOKEN_PLACEHOLDER = "Bearer PASTE_DEVICE_TOKEN_HERE"
# Only photos taken this recently are read, so an automation that runs whenever a
# bank app closes never re-reads an old slip or an unrelated photo.
SLIP_WINDOW_MINUTES = 15
# On-device keyword check before any text leaves the phone. Anything else in the
# camera roll is never sent.
SLIP_KEYWORDS = "สำเร็จ|successful|completed|จำนวนเงิน|เลขที่รายการ|รหัสอ้างอิง|transaction"


def uid() -> str:
    return str(uuid.uuid4()).upper()


def text_field(value: str) -> dict:
    return {
        "Value": {"string": value},
        "WFSerializationType": "WFTextTokenString",
    }


def token_field(output_uuid: str, output_name: str) -> dict:
    return {
        "Value": {
            "string": "\ufffc",
            "attachmentsByRange": {
                "{0, 1}": {
                    "OutputUUID": output_uuid,
                    "Type": "ActionOutput",
                    "OutputName": output_name,
                }
            },
        },
        "WFSerializationType": "WFTextTokenString",
    }


def direct_token(output_uuid: str, output_name: str) -> dict:
    return {
        "Value": {
            "OutputUUID": output_uuid,
            "Type": "ActionOutput",
            "OutputName": output_name,
        },
        "WFSerializationType": "WFTextTokenAttachment",
    }


def shortcut_input_token() -> dict:
    """Explicit reference to the Shortcut Input (the automation's Notification)."""
    return {
        "Value": {"Type": "ExtensionInput"},
        "WFSerializationType": "WFTextTokenAttachment",
    }


def field_item(key: str, value: dict | str, item_type: int = 0) -> dict:
    return {
        "WFItemType": item_type,
        "WFKey": text_field(key),
        "WFValue": text_field(value) if isinstance(value, str) else value,
    }


def field_dict(items: list[dict]) -> dict:
    return {
        "Value": {"WFDictionaryFieldValueItems": items},
        "WFSerializationType": "WFDictionaryFieldValue",
    }


def current_date_action(action_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.date",
        "WFWorkflowActionParameters": {"UUID": action_uuid},
    }


def format_date_action(action_uuid: str, date_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFInput": direct_token(date_uuid, "Date"),
            "WFDateFormatStyle": "Custom",
            "WFDateFormat": "yyyy-MM-dd'T'HH:mm:ssXXX",
            "WFDateFormatTimeZone": "Asia/Bangkok",
        },
    }


def dictionary_action(action_uuid: str, raw_uuid: str, capture_method: str, captured_at_uuid: str) -> dict:
    items = [
        field_item("raw_text", token_field(raw_uuid, "Text")),
        field_item("capture_method", capture_method),
        field_item("captured_at", token_field(captured_at_uuid, "Formatted Date")),
    ]
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.dictionary",
        "WFWorkflowActionParameters": {
            "WFItems": field_dict(items),
            "UUID": action_uuid,
        },
    }


def request_action(action_uuid: str, raw_text_uuid: str, capture_method: str, captured_at_uuid: str, raw_text_name: str = "Text") -> dict:
    headers = field_dict([
        field_item("Authorization", TOKEN_PLACEHOLDER),
        field_item("Content-Type", "application/json"),
    ])
    body = field_dict([
        field_item("raw_text", token_field(raw_text_uuid, raw_text_name)),
        field_item("capture_method", capture_method),
        field_item("captured_at", token_field(captured_at_uuid, "Formatted Date")),
    ])
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFURL": ENDPOINT,
            "WFHTTPMethod": "POST",
            "ShowHeaders": True,
            "WFHTTPHeaders": headers,
            "WFHTTPBodyType": "JSON",
            "WFJSONValues": body,
            "WFAllowsCellularAccess": 1,
            "WFAllowsRedirects": 1,
            "WFIgnoreCookies": 0,
            "WFTimeout": 60,
        },
    }


def quick_look_action(request_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.previewdocument",
        "WFWorkflowActionParameters": {
            "WFInput": direct_token(request_uuid, "Contents of URL"),
        },
    }


def conditional_action(action_uuid: str, grouping_uuid: str, mode: int, text_uuid: str | None = None) -> dict:
    parameters = {
        "UUID": action_uuid,
        "GroupingIdentifier": grouping_uuid,
        "WFControlFlowMode": mode,
    }
    if mode == 0:
        parameters.update({
            "WFCondition": 100,
            # The If input must be wrapped as a Variable. A bare attachment is read as
            # "no input", so "has any value" was always false and the request was skipped.
            "WFInput": {"Type": "Variable", "Variable": direct_token(text_uuid or "", "Text")},
        })
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
        "WFWorkflowActionParameters": parameters,
    }


def if_action(action_uuid: str, grouping_uuid: str, input_uuid: str, input_name: str, condition: int = 100, value: str | None = None) -> dict:
    """If <action output> has any value (100) / is (4) <value>."""
    parameters = {
        "UUID": action_uuid,
        "GroupingIdentifier": grouping_uuid,
        "WFControlFlowMode": 0,
        "WFCondition": condition,
        "WFInput": {"Type": "Variable", "Variable": direct_token(input_uuid, input_name)},
    }
    if value is not None:
        parameters["WFConditionalActionString"] = value
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
        "WFWorkflowActionParameters": parameters,
    }


def end_if_action(grouping_uuid: str) -> dict:
    return conditional_action(uid(), grouping_uuid, 2)


def find_recent_photo_action(action_uuid: str) -> dict:
    """Find Photos where Creation Date is in the last N minutes, latest first, limit 1."""
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.filter.photos",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "CustomOutputName": "Photos",
            "WFContentItemFilter": {
                "Value": {
                    "WFActionParameterFilterPrefix": 1,
                    "WFContentPredicateBoundedDate": False,
                    "WFActionParameterFilterTemplates": [
                        {
                            "Property": "Creation Date",
                            # 1001 = "is in the last"; Unit 64 = minutes (NSCalendarUnitMinute).
                            "Operator": 1001,
                            "Removable": True,
                            "Values": {"Number": str(SLIP_WINDOW_MINUTES), "Unit": 64},
                        }
                    ],
                },
                "WFSerializationType": "WFContentPredicateTableTemplate",
            },
            "WFContentItemSortProperty": "Creation Date",
            "WFContentItemSortOrder": "Latest First",
            "WFContentItemLimitEnabled": True,
            "WFContentItemLimitNumber": 1.0,
        },
    }


def make_slip_workflow(name: str) -> dict:
    """Read the newest photo taken in the last few minutes and send its OCR text if it
    looks like a completed slip. Silent unless a new slip reached the Inbox, so it can
    run as a Run Immediately automation when SCB EASY / TrueMoney closes and from Back
    Tap / the Action Button."""
    photos_uuid = uid()
    ocr_uuid = uid()
    match_uuid = uid()
    date_uuid = uid()
    formatted_date_uuid = uid()
    request_uuid = uid()
    status_uuid = uid()
    photo_group = uid()
    match_group = uid()
    status_group = uid()
    actions = [
        find_recent_photo_action(photos_uuid),
        if_action(uid(), photo_group, photos_uuid, "Photos"),
        {
            # Live Text runs on the phone; the image itself is never uploaded.
            "WFWorkflowActionIdentifier": "is.workflow.actions.extracttextfromimage",
            "WFWorkflowActionParameters": {
                "UUID": ocr_uuid,
                "CustomOutputName": "Slip Text",
                "WFImage": direct_token(photos_uuid, "Photos"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.text.match",
            "WFWorkflowActionParameters": {
                "UUID": match_uuid,
                "CustomOutputName": "Slip Keywords",
                "WFMatchTextPattern": SLIP_KEYWORDS,
                "WFMatchTextCaseSensitive": False,
                "text": token_field(ocr_uuid, "Slip Text"),
            },
        },
        if_action(uid(), match_group, match_uuid, "Slip Keywords"),
        current_date_action(date_uuid),
        format_date_action(formatted_date_uuid, date_uuid),
        request_action(request_uuid, ocr_uuid, "slip_image", formatted_date_uuid, "Slip Text"),
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.getvalueforkey",
            "WFWorkflowActionParameters": {
                "UUID": status_uuid,
                "CustomOutputName": "Status",
                "WFInput": direct_token(request_uuid, "Contents of URL"),
                "WFDictionaryKey": "status",
            },
        },
        # Only a newly queued slip notifies; a slip already in the Inbox (duplicate)
        # or a photo the server ignored stays silent.
        if_action(uid(), status_group, status_uuid, "Status", 4, "queued"),
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
            "WFWorkflowActionParameters": {
                "WFNotificationActionTitle": text_field("Money Tracker"),
                "WFNotificationActionBody": text_field("ส่งสลิปล่าสุดเข้า Inbox แล้ว เปิดแอปเพื่อตรวจและบันทึก"),
                "WFNotificationActionSound": False,
            },
        },
        end_if_action(status_group),
        end_if_action(match_group),
        end_if_action(photo_group),
    ]
    workflow = make_workflow(name, "slip_image", True)
    workflow["WFWorkflowActions"] = actions
    workflow["WFWorkflowHasShortcutInputVariables"] = False
    return workflow


def show_result_action(message: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.showresult",
        "WFWorkflowActionParameters": {"Text": text_field(message)},
    }


def make_workflow(name: str, capture_method: str, manual: bool) -> dict:
    date_uuid = uid()
    formatted_date_uuid = uid()
    screen_uuid = uid()
    text_uuid = uid()
    dictionary_uuid = uid()
    request_uuid = uid()

    detect_text = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.detect.text",
        "WFWorkflowActionParameters": {
            "CustomOutputName": "Text",
            "UUID": text_uuid,
        },
    }
    date_actions = [
        current_date_action(date_uuid),
        format_date_action(formatted_date_uuid, date_uuid),
    ]
    actions: list[dict] = []
    if manual:
        # Get Text from Input reads the screen action placed right before it.
        actions.extend(date_actions)
        actions.append(
            {
                "WFWorkflowActionIdentifier": "is.workflow.actions.getonscreencontext",
                "WFWorkflowActionParameters": {
                    "WFOnScreenContextResultType": "Text",
                    "UUID": screen_uuid,
                },
            }
        )
        actions.append(detect_text)
    else:
        # The notification text arrives as Shortcut Input. Read it first and bind it
        # explicitly: an implicit input after the date actions would be the
        # formatted date, so the server would receive a timestamp instead of the
        # notification.
        detect_text["WFWorkflowActionParameters"]["WFInput"] = shortcut_input_token()
        actions.append(detect_text)
        actions.extend(date_actions)
    if manual:
        actions.extend([
            dictionary_action(dictionary_uuid, text_uuid, capture_method, formatted_date_uuid),
            request_action(request_uuid, text_uuid, capture_method, formatted_date_uuid),
            quick_look_action(request_uuid),
        ])
    else:
        grouping_uuid = uid()
        actions.extend([
            conditional_action(uid(), grouping_uuid, 0, text_uuid),
            dictionary_action(dictionary_uuid, text_uuid, capture_method, formatted_date_uuid),
            # No Quick Look here: a Run Immediately automation must stay silent for
            # every bank/app notification. The app shows the last received result.
            request_action(request_uuid, text_uuid, capture_method, formatted_date_uuid),
            conditional_action(uid(), grouping_uuid, 1),
            show_result_action(
                "Money Tracker: ไม่ได้รับข้อความจาก Notification Automation\n"
                "ตรวจว่า Run Shortcut ส่ง Magic Variable: Notification หรือ Text แล้วลองใหม่"
            ),
            conditional_action(uid(), grouping_uuid, 2),
        ])

    return {
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowName": name,
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": -615917313,
            "WFWorkflowIconGlyphNumber": 61440,
        },
        "WFWorkflowClientVersion": "5037.0.19",
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowActions": actions,
        "WFWorkflowInputContentItemClasses": [
            "WFAppContentItem",
            "WFAppStoreAppContentItem",
            "WFArticleContentItem",
            "WFContactContentItem",
            "WFDateContentItem",
            "WFEmailAddressContentItem",
            "WFFolderContentItem",
            "WFGenericFileContentItem",
            "WFImageContentItem",
            "WFiTunesProductContentItem",
            "WFLocationContentItem",
            "WFDCMapsLinkContentItem",
            "WFAVAssetContentItem",
            "WFPDFContentItem",
            "WFPhoneNumberContentItem",
            "WFRichTextContentItem",
            "WFSafariWebPageContentItem",
            "WFStringContentItem",
            "WFURLContentItem",
        ],
        "WFWorkflowTypes": ["WFWorkflowTypeShowInSearch"],
        "WFQuickActionSurfaces": [],
        "WFWorkflowImportQuestions": [],
        "WFWorkflowHasShortcutInputVariables": not manual,
    }


def build(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    specs = [
        ("Money Tracker - Notification Inbox", "line_notification", False),
        ("Money Tracker - Manual Screen Capture", "whats_on_screen", True),
    ]
    workflows = [make_workflow(name, capture_method, manual) for name, capture_method, manual in specs]
    workflows.append(make_slip_workflow("Money Tracker - Slip ล่าสุด"))
    for workflow in workflows:
        name = workflow["WFWorkflowName"]
        bare = out_dir / f"{name}.unsigned.shortcut"
        signed = out_dir / f"{name}.shortcut"
        bare.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY, sort_keys=False))
        # The Shortcuts CLI wraps the bare workflow in Apple's AEA1 archive.
        subprocess.run(
            ["shortcuts", "sign", "--mode", "people-who-know-me", "--input", str(bare), "--output", str(signed)],
            check=True,
        )
        bare.unlink(missing_ok=True)
        print(signed)


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("outputs/shortcuts")
    build(target)
