"""Pauze en het schema van een laadpaal, voor de laadpaalkaart (v0.111.0).

Pauze gaat door de coach heen (`async_pause`), zodat hij het laden niet een
minuut later weer aanzet; hij vervalt als de kabel eruit gaat. Het schema is de
planning met een klaar-tijd, aan of uit, zoals de schuif op de coachkaart.
Zie entiteit.py voor het contract met de kaarten.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .entiteit import (
    AccuBediening, CoachEntiteit, async_airco_veld, async_batterij_veld, async_per_apparaat, async_schema, paal_schema,
)


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    await async_per_apparaat(
        hass, entry, async_add_entities,
        lambda device: device.get("type") == "laadpaal",
        lambda device, stand, settings: [PauzeSwitch(device, stand), SchemaSwitch(device, stand, settings)],
    )
    # De thuisbatterij (v0.112.0).
    await async_per_apparaat(
        hass, entry, async_add_entities,
        lambda device: device.get("type") == "thuisbatterij",
        lambda device, stand, settings: [VakantieSwitch(device, stand)],
    )
    # De boiler (v0.276.0): Nu opwarmen, tot het vat vol is.
    await async_per_apparaat(
        hass, entry, async_add_entities,
        lambda device: device.get("type") == "boiler",
        lambda device, stand, settings: [BoilerOpwarmen(device, stand)],
    )
    # De airco (v0.119.0): de pauze. Waarop hij aan mag is sinds v0.119.1 een
    # select met drie keuzes (`AanOpSelect` in select.py).
    await async_per_apparaat(
        hass, entry, async_add_entities,
        lambda device: device.get("type") == "airco",
        lambda device, stand, settings: [
            AircoSchakelaar(device, stand, "pauze", "paused", "mdi:pause-circle-outline"),
        ],
    )


class PauzeSwitch(CoachEntiteit, SwitchEntity):
    """Met de hand pauzeren, via de coach."""

    _attr_icon = "mdi:pause-circle-outline"

    def __init__(self, device: dict[str, Any], stand: dict[str, Any] | None) -> None:
        super().__init__(device, stand, "pauze")

    def _kern(self) -> Any:
        return self.is_on

    @property
    def is_on(self) -> bool:
        return bool(self._stand.get("paused"))

    async def async_turn_on(self, **_kwargs: Any) -> None:
        from .coach import async_get_coach

        async_get_coach(self.hass).async_pause(self._device_id, True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        from .coach import async_get_coach

        async_get_coach(self.hass).async_pause(self._device_id, False)


class SchemaSwitch(CoachEntiteit, SwitchEntity):
    """De planning met een klaar-tijd aan of uit."""

    _attr_icon = "mdi:calendar-clock"

    def __init__(self, device: dict[str, Any], stand: dict[str, Any] | None, settings: dict[str, Any]) -> None:
        super().__init__(device, stand, "schema", settings)

    @property
    def is_on(self) -> bool:
        return paal_schema(self._settings, self._device_id)["schema_aan"]

    async def async_turn_on(self, **_kwargs: Any) -> None:
        await async_schema(self.hass, self._device_id, enabled=True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        await async_schema(self.hass, self._device_id, enabled=False)


class VakantieSwitch(AccuBediening, CoachEntiteit, SwitchEntity):
    """De vakantiestand van de thuisbatterij (v0.112.0): onder de grens uit Apparaten blijven."""

    _attr_icon = "mdi:palm-tree"

    def __init__(self, device: dict[str, Any], stand: dict[str, Any] | None) -> None:
        super().__init__(device, stand, "vakantiestand")

    @property
    def is_on(self) -> bool:
        return bool((self._device.get("battery") or {}).get("holiday"))

    async def async_turn_on(self, **_kwargs: Any) -> None:
        await async_batterij_veld(self.hass, self._device_id, "holiday", True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        await async_batterij_veld(self.hass, self._device_id, "holiday", False)


class AircoSchakelaar(CoachEntiteit, SwitchEntity):
    """Een keuze van de bewoner voor zijn airco (v0.119.0): de pauze.

    Hetzelfde veld als in Instellen achter de kaart (`airco` in de instellingen
    van het apparaat). Bij pauze zet de coach uit wat hij zelf aanzette en doet
    verder niets; zie docs/airco.md.
    """

    def __init__(
        self, device: dict[str, Any], stand: dict[str, Any] | None, sleutel: str, veld: str, icoon: str
    ) -> None:
        super().__init__(device, stand, sleutel)
        self._veld = veld
        self._attr_icon = icoon

    def _kern(self) -> Any:
        return self.is_on

    @property
    def is_on(self) -> bool:
        return bool((self._device.get("airco") or {}).get(self._veld))

    async def async_turn_on(self, **_kwargs: Any) -> None:
        await async_airco_veld(self.hass, self._device_id, self._veld, True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        await async_airco_veld(self.hass, self._device_id, self._veld, False)


class BoilerOpwarmen(CoachEntiteit, SwitchEntity):
    """Nu opwarmen (v0.276.0): de stroom erop tot het vat vol is, over de prijs en het plan heen, zoals Snelladen.

    Gaat vanzelf uit als het vat vol is. Met het schema uit stuurt de coach niet en staat de stroom er toch op: dan
    niet beschikbaar.
    """

    _attr_icon = "mdi:water-boiler"

    def __init__(self, device: dict[str, Any], stand: dict[str, Any] | None) -> None:
        super().__init__(device, stand, "nu_opwarmen")

    def _kern(self) -> Any:
        return (self.is_on, self.available)

    @property
    def available(self) -> bool:
        return (self._stand or {}).get("rule") != "schema-uit"

    @property
    def is_on(self) -> bool:
        return bool(self._stand.get("boost"))

    async def async_turn_on(self, **_kwargs: Any) -> None:
        from .coach import async_get_coach

        async_get_coach(self.hass).async_boost(self._device_id, True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        from .coach import async_get_coach

        async_get_coach(self.hass).async_boost(self._device_id, False)
