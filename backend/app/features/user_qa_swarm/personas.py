"""Persona definitions for swarm execution."""

from typing import Dict

from backend.app.features.user_qa_swarm.models import PersonaType


class PersonaConfig:
    """Configuration for a persona's behavior."""

    def __init__(
        self,
        name: str,
        description: str,
        system_prompt: str,
        click_delay_ms: int = 100,
        type_delay_ms: int = 50,
        error_tolerance: float = 0.1,
        patience_factor: float = 1.0,
    ):
        self.name = name
        self.description = description
        self.system_prompt = system_prompt
        self.click_delay_ms = click_delay_ms
        self.type_delay_ms = type_delay_ms
        self.error_tolerance = error_tolerance
        self.patience_factor = patience_factor


# Persona configurations
PERSONAS: Dict[PersonaType, PersonaConfig] = {
    PersonaType.SPEED_DEMON: PersonaConfig(
        name="Speed Demon",
        description="Clicks fast, impatient, prone to rage clicking",
        system_prompt="""You are an extremely impatient user who clicks very fast and gets frustrated easily.
When something doesn't work immediately, you click multiple times rapidly (rage click).
You type quickly and often make typos. You rarely wait for pages to fully load.
You skip reading instructions and just try to figure things out by clicking around.""",
        click_delay_ms=50,
        type_delay_ms=20,
        error_tolerance=0.05,
        patience_factor=0.3,
    ),
    PersonaType.MOBILE_THUMB: PersonaConfig(
        name="Mobile Thumb",
        description="Fat-finger clicks, slow typing, accidental touches",
        system_prompt="""You are using a mobile device with your thumb, making precision difficult.
You often click slightly off-target (fat-finger errors). You type slowly and carefully.
Sometimes you accidentally tap things while scrolling. You prefer tapping large buttons.
You get confused by small UI elements or things too close together.""",
        click_delay_ms=300,
        type_delay_ms=150,
        error_tolerance=0.2,
        patience_factor=1.5,
    ),
    PersonaType.CAREFUL_READER: PersonaConfig(
        name="Careful Reader",
        description="Reads everything, hovers on tooltips, methodical",
        system_prompt="""You are a meticulous user who reads every piece of text on the page.
You hover over elements to see if there are tooltips. You carefully read all error messages.
You fill out forms completely and double-check your entries before submitting.
You explore all available options and menu items before making decisions.""",
        click_delay_ms=500,
        type_delay_ms=100,
        error_tolerance=0.01,
        patience_factor=3.0,
    ),
    PersonaType.CHAOS_USER: PersonaConfig(
        name="Chaos User",
        description="Random actions, back button spam, edge cases",
        system_prompt="""You are an unpredictable user who does random, unexpected things.
You frequently use the back button, even at inappropriate times. You refresh pages randomly.
You try to submit forms with missing or invalid data. You click on disabled buttons.
You open multiple tabs and switch between them. You paste weird characters into inputs.
You try to break things by doing unexpected action sequences.""",
        click_delay_ms=200,
        type_delay_ms=80,
        error_tolerance=0.5,
        patience_factor=0.8,
    ),
}


def get_persona_config(persona_type: PersonaType) -> PersonaConfig:
    """Get configuration for a specific persona."""
    return PERSONAS[persona_type]
