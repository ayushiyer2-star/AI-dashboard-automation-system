"""Thin gateway over the Anthropic SDK: one place for model policy, retries, fallbacks and error mapping."""

from __future__ import annotations

import logging
import os
from typing import Any

import anthropic

from app.core.config import Settings

log = logging.getLogger("app.ai")

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class AIError(Exception):
    """An AI-layer failure with an HTTP status the API layer can return as-is."""

    def __init__(self, message: str, status_code: int = 502, code: str = "ai_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


class AIRefusal(AIError):
    def __init__(self, category: str | None, explanation: str | None):
        msg = "Claude declined this request" + (f" ({category})" if category else "")
        super().__init__(msg, status_code=422, code="ai_refusal")
        self.category = category
        self.explanation = explanation


class ClaudeGateway:
    def __init__(self, settings: Settings, client: Any | None = None):
        self.settings = settings
        self._client = client

    # ---- configuration ----
    @property
    def configured(self) -> bool:
        if self._client is not None:
            return True
        return bool(
            self.settings.anthropic_api_key
            or os.environ.get("ANTHROPIC_API_KEY")
            or os.environ.get("ANTHROPIC_AUTH_TOKEN")
            or os.environ.get("ANTHROPIC_PROFILE")
        )

    @property
    def client(self) -> Any:
        if self._client is None:
            kwargs: dict[str, Any] = {
                "timeout": self.settings.claude_timeout_seconds,
                "max_retries": self.settings.claude_max_retries,
            }
            if self.settings.anthropic_api_key:
                kwargs["api_key"] = self.settings.anthropic_api_key.get_secret_value()
            try:
                # No key in settings -> SDK resolves ANTHROPIC_API_KEY / AUTH_TOKEN / `ant auth login` profile.
                self._client = anthropic.AsyncAnthropic(**kwargs)
            except Exception as exc:  # missing credentials etc.
                raise AIError(f"Claude API is not configured: {exc}", status_code=503, code="ai_not_configured")
        return self._client

    def resolve_model(self, requested: str | None) -> str:
        if not requested:
            return self.settings.claude_model
        if requested not in self.settings.claude_allowed_models:
            raise AIError(
                f"Model '{requested}' is not allowed. Allowed: {', '.join(self.settings.claude_allowed_models)}",
                status_code=400, code="model_not_allowed",
            )
        return requested

    def _supports_fallback(self, model: str) -> bool:
        # Haiku 5.5 has no server-side fallback; Opus / Sonnet 5.5 do.
        return self.settings.claude_refusal_fallback and not model.startswith("claude-haiku")

    # ---- calls ----
    async def create(
        self,
        *,
        model: str,
        system: str,
        messages: list[dict[str, Any]],
        effort: str | None = None,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: dict[str, Any] | None = None,
        json_schema: dict[str, Any] | None = None,
        max_tokens: int | None = None,
    ) -> Any:
        output_config: dict[str, Any] = {"effort": effort or self.settings.claude_effort}
        if json_schema is not None:
            output_config["format"] = {"type": "json_schema", "schema": json_schema}

        params: dict[str, Any] = {
            "model": model,
            "max_tokens": max_tokens or self.settings.claude_max_tokens,
            "system": system,
            "messages": messages,
            "output_config": output_config,
            "cache_control": {"type": "ephemeral"},  # stable system prompt + tools are cached across calls
        }
        if tools:
            params["tools"] = tools
        if tool_choice:
            params["tool_choice"] = tool_choice

        try:
            if self._supports_fallback(model):
                resp = await self.client.beta.messages.create(betas=[FALLBACK_BETA], fallbacks="default", **params)
            else:
                resp = await self.client.messages.create(**params)
        except anthropic.AuthenticationError:
            raise AIError("Claude API credentials are invalid", status_code=503, code="ai_auth")
        except anthropic.PermissionDeniedError:
            raise AIError("Claude API key lacks permission for this model", status_code=503, code="ai_permission")
        except anthropic.NotFoundError:
            raise AIError(f"Model '{model}' was not found", status_code=400, code="ai_model_not_found")
        except anthropic.RateLimitError:
            raise AIError("Claude API rate limit reached, try again shortly", status_code=429, code="ai_rate_limited")
        except anthropic.BadRequestError as exc:
            raise AIError(f"Claude API rejected the request: {exc.message}", status_code=502, code="ai_bad_request")
        except anthropic.APIStatusError as exc:
            raise AIError(f"Claude API error ({exc.status_code})", status_code=502, code="ai_upstream")
        except anthropic.APIConnectionError:
            raise AIError("Could not reach the Claude API", status_code=503, code="ai_unreachable")

        if resp.stop_reason == "refusal":
            details = getattr(resp, "stop_details", None)
            raise AIRefusal(getattr(details, "category", None), getattr(details, "explanation", None))
        log.info("claude call", extra={
            "model": resp.model, "tokens_in": resp.usage.input_tokens, "tokens_out": resp.usage.output_tokens,
        })
        return resp

    async def ping(self, model: str) -> tuple[bool, str]:
        """Cheap reachability check (Models API, no tokens billed)."""
        try:
            info = await self.client.models.retrieve(model)
            return True, f"{getattr(info, 'display_name', model)} available"
        except AIError as exc:
            return False, exc.message
        except anthropic.AuthenticationError:
            return False, "Invalid credentials"
        except anthropic.NotFoundError:
            return False, f"Model '{model}' not found for this account"
        except anthropic.APIConnectionError:
            return False, "Could not reach api.anthropic.com"
        except anthropic.APIStatusError as exc:
            return False, f"API error {exc.status_code}"


def text_of(resp: Any) -> str:
    return "".join(b.text for b in resp.content if getattr(b, "type", None) == "text").strip()


def usage_of(resp: Any) -> dict[str, int]:
    u = resp.usage
    return {
        "input_tokens": u.input_tokens or 0,
        "output_tokens": u.output_tokens or 0,
        "cache_read_input_tokens": getattr(u, "cache_read_input_tokens", 0) or 0,
        "cache_creation_input_tokens": getattr(u, "cache_creation_input_tokens", 0) or 0,
    }
