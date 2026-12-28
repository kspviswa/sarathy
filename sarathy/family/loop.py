"""The Sarathy a family member talks to.

Its own loop, not a mode of the owner's: the owner's is built around one workspace,
and it holds a shell, the knowledge base, jobs and other machines. This one is built
around the person's folder and simply does not have those tools, so there is no list
of exceptions to keep complete.
"""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING
from urllib.parse import urljoin

import aiohttp
from loguru import logger

from sarathy.agent.builtin_commands import BUILTIN_COMMANDS
from sarathy.agent.context import ContextBuilder
from sarathy.agent.loop import AgentLoop
from sarathy.agent.tools.filesystem import EditFileTool, ListDirTool, ReadFileTool, WriteFileTool
from sarathy.agent.tools.memory import MemoryTool
from sarathy.agent.tools.web import WebFetchTool, create_web_search_tool
from sarathy.bus.events import InboundMessage, OutboundMessage
from sarathy.channels.dashboard.media_proxy import (
    _PinnedResolver,
    normalise_url,
    read_capped,
    resolve_public_ips,
)

if TYPE_CHECKING:
    from sarathy.family.people import Family

# Every other command changes the gateway, runs a shell, spends on another model, or
# (clear) erases a chat the owner is meant to see.
COMMANDS = ("new", "stop", "steer")

_MAX_PAGE_BYTES = 5 * 1024 * 1024
_MAX_REDIRECTS = 5


class PublicWebFetchTool(WebFetchTool):
    """web_fetch, for addresses on the public internet only.

    The gateway's machine can reach its own services, the home network and the
    tailnet. A person who asks Sarathy to open one of those must not get it.
    """

    async def _get(self, url: str) -> tuple[int, str, str, str]:
        for _ in range(_MAX_REDIRECTS + 1):
            url, host, port = normalise_url(url)
            resolver = _PinnedResolver(await resolve_public_ips(host, port))
            async with (
                aiohttp.ClientSession(
                    connector=aiohttp.TCPConnector(resolver=resolver),
                    timeout=aiohttp.ClientTimeout(total=30),
                ) as client,
                client.get(
                    url, headers={"User-Agent": self.user_agent}, allow_redirects=False
                ) as r,
            ):
                if r.status in (301, 302, 303, 307, 308) and r.headers.get("Location"):
                    url = urljoin(url, r.headers["Location"])
                    continue
                r.raise_for_status()
                body = await read_capped(r, _MAX_PAGE_BYTES)
                text = body.decode(r.charset or "utf-8", errors="replace")
                return r.status, url, r.headers.get("Content-Type", ""), text
        raise ValueError("too many redirects")


class FamilyContext(ContextBuilder):
    """The prompt for one person: who they are and what Sarathy remembers of them."""

    def __init__(self, family: Family, pid: str):
        super().__init__(family.people.workspace(pid))
        self._family = family
        self._pid = pid

    def build_system_prompt(
        self, skill_names: list[str] | None = None, channel: str | None = None
    ) -> str:
        person = self._family.people.get(self._pid) or {"name": self._pid, "city": "", "note": ""}
        about = [f"You are talking to {person['name']}, a member of your owner's family."]
        if person["city"]:
            about.append(f"They live in {person['city']}.")
        if person["note"]:
            about.append(f"About them: {person['note']}")
        parts = [
            "# Sarathy\n\nYou are Sarathy, a helpful, warm and clear assistant.\n\n"
            + "\n".join(about),
            """## What you can do here
- Answer questions, and look things up with web_search and web_fetch.
- Keep files for them with the file tools. Use relative paths, such as "recipes/dal.md".
- Remember lasting things about them with the `memory` tool.

You cannot run commands, start jobs, send messages or reach other machines, and you
have nothing of anyone else's: no notes, chats or files. Say so plainly if asked.
Never claim a result you do not have.""",
        ]
        for text in (self.memory.get_user_context(), self.memory.get_memory_context()):
            if text:
                parts.append(text)
        parts.append(self._get_topic_signal_block())
        if channel == "voice":
            parts.append(
                "## Voice\nThey are speaking with you and hear your reply. Answer in a few"
                " plain sentences, with no markdown."
            )
        else:
            from sarathy.channels.dashboard.uiblocks import ui_block_prompt, wants_ui_blocks

            if wants_ui_blocks(channel):
                parts.append(ui_block_prompt())
        return "\n\n---\n\n".join(parts)


class FamilyLoop(AgentLoop):
    def __init__(self, owner: AgentLoop, family: Family, pid: str):
        self._files = family.people.workspace(pid) / "files"
        self._files.mkdir(parents=True, exist_ok=True)
        super().__init__(
            bus=owner.bus,
            provider=owner.provider,
            workspace=family.people.workspace(pid),
            model=owner.model,
            max_iterations=owner.max_iterations,
            temperature=owner.temperature,
            max_tokens=owner.max_tokens,
            memory_window=owner.memory_window,
            web_search_config=owner.web_search_config,
            restrict_to_workspace=True,
            session_manager=family.sessions(pid),
            context_length=owner.context_length,
            channels_config=owner.channels_config,
            reasoning_effort=owner.reasoning_effort,
            runtime=owner.runtime,
        )
        context = FamilyContext(family, pid)
        # One store for the prompt and the memory tool: it guards its files with a lock.
        context.memory = self.memory_store
        self.context = context

    def _register_default_tools(self) -> None:
        for cls in (ReadFileTool, WriteFileTool, EditFileTool, ListDirTool):
            self.tools.register(cls(workspace=self._files, allowed_dir=self._files))
        if self.web_search_config.enabled:
            self.tools.register(
                create_web_search_tool(
                    provider=self.web_search_config.provider,
                    api_key=self.web_search_config.api_key,
                    max_results=self.web_search_config.max_results,
                )
            )
        self.tools.register(PublicWebFetchTool())
        self.tools.register(MemoryTool(memory_store=self.memory_store))

    async def accept(self, msg: InboundMessage) -> None:
        """Take one message of this person, as the owner's loop does in ``run``."""
        text = msg.content.strip()
        name = text.split()[0][1:].lower() if text.startswith("/") and len(text) > 1 else ""
        if name in BUILTIN_COMMANDS and name not in COMMANDS:
            await self.bus.publish_outbound(
                OutboundMessage(
                    channel=msg.channel,
                    chat_id=msg.chat_id,
                    content=f"/{name} is not available here.",
                    metadata={"_notice": True},
                )
            )
        elif name == "stop":
            await self._handle_stop(msg)
        elif name == "steer":
            await self._handle_steer(msg)
        else:
            self._spawn_dispatch(msg)

    async def cancel_everything(self) -> None:
        for key in list(self._active_tasks):
            try:
                await self.cancel_session_tasks(key)
            except asyncio.CancelledError:
                raise
            except Exception as err:
                logger.warning("Could not stop {}: {}", key, err)

