"""The macro-regions other than Nice: box to download (west, south, east, north), main town first, then the communes on the map.
Every commune belongs to one region only. The high valleys beyond these are left out."""
REGIONS = {
    "cannes": dict(box=(6.8400, 43.4800, 7.2050, 43.7000), title="Cannes", centre=(7.0174, 43.5519), towns=[
        "Cannes", "Antibes", "Cagnes-sur-Mer", "Le Cannet", "Vallauris", "Mandelieu-la-Napoule", "Mougins", "Théoule-sur-Mer", "Villeneuve-Loubet", "Biot", "Valbonne"]),
    "grasse": dict(box=(6.6700, 43.5500, 7.1900, 43.8900), title="Grasse", centre=(6.9236, 43.6585), towns=[
        "Grasse", "Mouans-Sartoux", "Pégomas", "La Roquette-sur-Siagne", "Auribeau-sur-Siagne", "Peymeinade", "Le Tignet", "Spéracèdes", "Cabris", "Saint-Cézaire-sur-Siagne",
        "Saint-Vallier-de-Thiey", "Châteauneuf-Grasse", "Opio", "Le Rouret", "Roquefort-les-Pins", "Le Bar-sur-Loup", "Gourdon", "Tourrettes-sur-Loup", "Vence", "Saint-Paul-de-Vence",
        "La Colle-sur-Loup", "Caussols", "Cipières", "Courmes", "Coursegoules", "Gréolières", "Bézaudun-les-Alpes"]),
    "menton": dict(box=(7.2700, 43.7000, 7.5700, 43.9900), title="Monaco and Menton", centre=(7.4215, 43.7395), towns=[
        "Monaco", "Menton", "Beausoleil", "Cap-d'Ail", "Roquebrune-Cap-Martin", "La Turbie", "Èze", "Castellar", "Gorbio", "Sainte-Agnès", "Castillon", "Sospel", "Peille", "Peillon",
        "L'Escarène", "Blausasc", "Touët-de-l'Escarène", "Lucéram", "Berre-les-Alpes", "Contes", "Châteauneuf-Villevieille", "Bendejun", "Coaraze"]),
}
