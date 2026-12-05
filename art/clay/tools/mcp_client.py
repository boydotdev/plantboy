"""Inspect the live scene, or execute a small Python file through the actual MCP server.

uv run --python 3.11 --with blender-mcp==1.9.1 python art/clay/tools/mcp_client.py [file.py]
"""
import asyncio
import os
from pathlib import Path
import shutil
import sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    uvx = shutil.which('uvx')
    if uvx is None:
        raise SystemExit('Install uv and put uvx on PATH first.')
    parameters = StdioServerParameters(
        command=uvx,
        args=['--python', '3.11', 'blender-mcp==1.9.1'],
        env={**os.environ, 'DISABLE_TELEMETRY': 'true', 'BLENDER_HOST': '127.0.0.1', 'BLENDER_PORT': '9876'},
    )
    async with stdio_client(parameters) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            if len(sys.argv) == 1:
                result = await session.call_tool('get_scene_info', {'user_prompt': 'Inspect the Plantboy clay production scene'})
            else:
                path = Path(sys.argv[1]).resolve()
                code = f"__file__ = {str(path)!r}\n" + path.read_text()
                result = await session.call_tool('execute_blender_code', {'code': code, 'user_prompt': 'Author Plantboy clay assets'})
            print(result.model_dump_json())
            if result.isError:
                raise SystemExit(1)

asyncio.run(main())
