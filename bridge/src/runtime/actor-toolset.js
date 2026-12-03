export function buildToolset({ biliTools, knowledgeTool, permissionTool, askOwnerTool, forgetTool, confideTool, milestoneTool, diaryTool, readDiaryTool, screenTool, momentTool, speakTool, drawTool, singTool, groupTool, searchMemoryTool }) {
  return [biliTools, knowledgeTool, permissionTool, askOwnerTool, forgetTool, confideTool, milestoneTool, diaryTool, readDiaryTool, screenTool, momentTool, speakTool, drawTool, singTool, groupTool, searchMemoryTool].flat().filter(Boolean);
}
