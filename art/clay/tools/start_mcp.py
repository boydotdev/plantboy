"""Start Blender MCP on loopback. Run with Blender's GUI, using --python."""
import bpy
import addon_utils

addon_utils.enable('blender_mcp', default_set=True, persistent=True)
import blender_mcp
preferences = bpy.context.preferences.addons['blender_mcp'].preferences
preferences.telemetry_consent = False
bpy.context.scene.blendermcp_auto_start_server = False
bpy.context.scene.blendermcp_port = 9876
bpy.ops.wm.save_userpref()
server = blender_mcp.BlenderMCPServer(host='127.0.0.1', port=9876)
server.start()
bpy.types.Scene.plantboy_mcp_server = server
print('Plantboy: Blender MCP listening on 127.0.0.1:9876')
