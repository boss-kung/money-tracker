const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '../scripts/build_ios_shortcuts.py'), 'utf8')

test('notification Shortcut guards empty automation input before HTTP', () => {
  const scriptPath = path.join(__dirname, '../scripts/build_ios_shortcuts.py')
  const probe = [
    'import importlib.util, json',
    `spec=importlib.util.spec_from_file_location("builder", ${JSON.stringify(scriptPath)})`,
    'mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
    'wf=mod.make_workflow("test", "line_notification", False)',
    'print(json.dumps(wf["WFWorkflowActions"]))',
  ].join(';')
  const actions = JSON.parse(execFileSync('python3', ['-c', probe], { encoding: 'utf8' }))
  const identifiers = actions.map(action => action.WFWorkflowActionIdentifier)
  assert.deepEqual(identifiers, [
    'is.workflow.actions.detect.text',
    'is.workflow.actions.date',
    'is.workflow.actions.format.date',
    'is.workflow.actions.conditional',
    'is.workflow.actions.dictionary',
    'is.workflow.actions.downloadurl',
    'is.workflow.actions.conditional',
    'is.workflow.actions.showresult',
    'is.workflow.actions.conditional',
  ])
  assert.deepEqual(actions.filter(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.conditional').map(action => action.WFWorkflowActionParameters.WFControlFlowMode), [0, 1, 2])
  assert.match(source, /"WFCondition": 100/)
  assert.match(source, /ไม่ได้รับข้อความจาก Notification Automation/)
  assert.match(source, /Magic Variable: Notification หรือ Text/)
})

test('generated workflows preserve the supported capture methods and screen action', () => {
  assert.match(source, /"line_notification"/)
  assert.match(source, /"whats_on_screen"/)
  assert.match(source, /is\.workflow\.actions\.getonscreencontext/)
  assert.match(source, /is\.workflow\.actions\.detect\.text/)
  assert.match(source, /ingest-shortcut-capture/)
  assert.match(source, /Bearer PASTE_DEVICE_TOKEN_HERE/)
})

test('both native workflows capture one offset-bearing date before posting', () => {
  const scriptPath = path.join(__dirname, '../scripts/build_ios_shortcuts.py')
  const probe = [
    'import importlib.util, json',
    `spec=importlib.util.spec_from_file_location("builder", ${JSON.stringify(scriptPath)})`,
    'mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
    'print(json.dumps([mod.make_workflow("notification", "line_notification", False), mod.make_workflow("manual", "whats_on_screen", True)]))',
  ].join(';')
  const workflows = JSON.parse(execFileSync('python3', ['-c', probe], { encoding: 'utf8' }))

  for (const workflow of workflows) {
    const actions = workflow.WFWorkflowActions
    const dateActions = actions.filter(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.date')
    const formatActions = actions.filter(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.format.date')
    assert.equal(dateActions.length, 1)
    assert.equal(formatActions.length, 1)
    const dateIndex = actions.indexOf(dateActions[0])
    const formatIndex = actions.indexOf(formatActions[0])
    const requestIndex = actions.findIndex(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.downloadurl')
    const request = actions[requestIndex]
    assert.ok(dateIndex >= 0 && formatIndex === dateIndex + 1 && formatIndex < requestIndex)
    assert.equal(formatActions[0].WFWorkflowActionParameters.WFDateFormat, "yyyy-MM-dd'T'HH:mm:ssXXX")

    const formattedUuid = formatActions[0].WFWorkflowActionParameters.UUID
    const hasCapturedAtBinding = value => value?.WFValue?.Value?.attachmentsByRange?.['{0, 1}']?.OutputUUID === formattedUuid
    const dictionary = actions.find(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.dictionary')
    const dictionaryItems = dictionary.WFWorkflowActionParameters.WFItems.Value.WFDictionaryFieldValueItems
    assert.ok(dictionaryItems.some(item => item.WFKey.Value.string === 'captured_at' && hasCapturedAtBinding(item)))
    const requestItems = request.WFWorkflowActionParameters.WFJSONValues.Value.WFDictionaryFieldValueItems
    assert.ok(requestItems.some(item => item.WFKey.Value.string === 'captured_at' && hasCapturedAtBinding(item)))
  }

  assert.doesNotMatch(source, /202\d-\d\d-\d\dT\d\d:/)
  assert.match(source, /Bearer PASTE_DEVICE_TOKEN_HERE/)
})

test('notification workflow reads the automation input, never an earlier action output', () => {
  const scriptPath = path.join(__dirname, '../scripts/build_ios_shortcuts.py')
  const probe = [
    'import importlib.util, json',
    `spec=importlib.util.spec_from_file_location("builder", ${JSON.stringify(scriptPath)})`,
    'mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
    'print(json.dumps([mod.make_workflow("notification", "line_notification", False), mod.make_workflow("manual", "whats_on_screen", True)]))',
  ].join(';')
  const [notification, manual] = JSON.parse(execFileSync('python3', ['-c', probe], { encoding: 'utf8' }))

  const notificationActions = notification.WFWorkflowActions
  const detect = notificationActions[0]
  assert.equal(detect.WFWorkflowActionIdentifier, 'is.workflow.actions.detect.text')
  assert.deepEqual(detect.WFWorkflowActionParameters.WFInput, {
    Value: { Type: 'ExtensionInput' },
    WFSerializationType: 'WFTextTokenAttachment',
  })
  assert.equal(notification.WFWorkflowHasShortcutInputVariables, true)
  const notificationIf = notificationActions.find(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.conditional')
  assert.equal(notificationIf.WFWorkflowActionParameters.WFInput.Type, 'Variable')
  assert.equal(notificationIf.WFWorkflowActionParameters.WFInput.Variable.Value.OutputUUID, detect.WFWorkflowActionParameters.UUID)
  const textUuid = detect.WFWorkflowActionParameters.UUID
  const request = notificationActions.find(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.downloadurl')
  const rawText = request.WFWorkflowActionParameters.WFJSONValues.Value.WFDictionaryFieldValueItems.find(item => item.WFKey.Value.string === 'raw_text')
  assert.equal(rawText.WFValue.Value.attachmentsByRange['{0, 1}'].OutputUUID, textUuid)
  // A Run Immediately automation must not open Quick Look for every notification.
  assert.equal(notificationActions.some(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.previewdocument'), false)

  const manualIds = manual.WFWorkflowActions.map(action => action.WFWorkflowActionIdentifier)
  assert.equal(manualIds.indexOf('is.workflow.actions.detect.text'), manualIds.indexOf('is.workflow.actions.getonscreencontext') + 1)
  assert.ok(manualIds.includes('is.workflow.actions.previewdocument'))
})

function loadSlipWorkflow() {
  const scriptPath = path.join(__dirname, '../scripts/build_ios_shortcuts.py')
  const probe = [
    'import importlib.util, json',
    `spec=importlib.util.spec_from_file_location("builder", ${JSON.stringify(scriptPath)})`,
    'mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
    'print(json.dumps(mod.make_slip_workflow("Money Tracker - Slip ล่าสุด")))',
  ].join(';')
  return JSON.parse(execFileSync('python3', ['-c', probe], { encoding: 'utf8' }))
}

test('slip Shortcut reads only the newest recent photo, on device, and sends text only when it looks like a slip', () => {
  const workflow = loadSlipWorkflow()
  const actions = workflow.WFWorkflowActions
  assert.deepEqual(actions.map(action => action.WFWorkflowActionIdentifier), [
    'is.workflow.actions.filter.photos',
    'is.workflow.actions.conditional',
    'is.workflow.actions.extracttextfromimage',
    'is.workflow.actions.text.match',
    'is.workflow.actions.conditional',
    'is.workflow.actions.date',
    'is.workflow.actions.format.date',
    'is.workflow.actions.downloadurl',
    'is.workflow.actions.getvalueforkey',
    'is.workflow.actions.conditional',
    'is.workflow.actions.notification',
    'is.workflow.actions.conditional',
    'is.workflow.actions.conditional',
    'is.workflow.actions.conditional',
  ])
  const [photos, , ocr, match] = actions
  const filter = photos.WFWorkflowActionParameters
  assert.equal(filter.WFContentItemLimitNumber, 1)
  assert.equal(filter.WFContentItemSortOrder, 'Latest First')
  const [window] = filter.WFContentItemFilter.Value.WFActionParameterFilterTemplates
  assert.deepEqual([window.Property, window.Operator, window.Values], ['Creation Date', 1001, { Number: '15', Unit: 64 }])
  assert.equal(ocr.WFWorkflowActionParameters.WFImage.Value.OutputUUID, filter.UUID)
  assert.match(match.WFWorkflowActionParameters.WFMatchTextPattern, /สำเร็จ/)
  assert.equal(match.WFWorkflowActionParameters.text.Value.attachmentsByRange['{0, 1}'].OutputUUID, ocr.WFWorkflowActionParameters.UUID)

  // Ifs are properly nested and closed: photo → keywords → queued.
  const conditionals = actions.filter(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.conditional').map(action => action.WFWorkflowActionParameters)
  assert.deepEqual(conditionals.map(item => item.WFControlFlowMode), [0, 0, 0, 2, 2, 2])
  assert.deepEqual(conditionals.slice(3).map(item => item.GroupingIdentifier), conditionals.slice(0, 3).map(item => item.GroupingIdentifier).reverse())
  assert.equal(conditionals[0].WFInput.Variable.Value.OutputUUID, filter.UUID)
  assert.equal(conditionals[1].WFInput.Variable.Value.OutputUUID, match.WFWorkflowActionParameters.UUID)
  assert.deepEqual([conditionals[2].WFCondition, conditionals[2].WFConditionalActionString], [4, 'queued'])

  // The request is inside the keyword check and posts the OCR text as a slip.
  const requestIndex = actions.findIndex(action => action.WFWorkflowActionIdentifier === 'is.workflow.actions.downloadurl')
  assert.ok(requestIndex > 4)
  const body = actions[requestIndex].WFWorkflowActionParameters.WFJSONValues.Value.WFDictionaryFieldValueItems
  const field = key => body.find(item => item.WFKey.Value.string === key)
  assert.equal(field('raw_text').WFValue.Value.attachmentsByRange['{0, 1}'].OutputUUID, ocr.WFWorkflowActionParameters.UUID)
  assert.equal(field('capture_method').WFValue.Value.string, 'slip_image')
  assert.equal(field('captured_at').WFValue.Value.attachmentsByRange['{0, 1}'].OutputName, 'Formatted Date')

  // Silent automation: no Quick Look, no Show Result, no image upload.
  const ids = actions.map(action => action.WFWorkflowActionIdentifier)
  assert.equal(ids.includes('is.workflow.actions.previewdocument'), false)
  assert.equal(ids.includes('is.workflow.actions.showresult'), false)
  assert.doesNotMatch(JSON.stringify(body), /Photos/)
  assert.equal(workflow.WFWorkflowName, 'Money Tracker - Slip ล่าสุด')
  assert.match(source, /make_slip_workflow\("Money Tracker - Slip ล่าสุด"\)/)
})
