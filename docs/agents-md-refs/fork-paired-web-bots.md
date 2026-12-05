# Paired Web Bot sidebar (fork)

The desktop host is the source for its Bot Squads and effective default dynamic
avatar. Paired Web displays the host's Squads as read-only. Browser-created
Squads and local fold preferences are still separate. A projected Squad only
shows members that can be resolved on its owning host.

Set the default pack in the host's desktop settings. Paired Web requests its
rendered avatar data from that host; uploaded images and individually assigned
packs retain their existing behavior. An older or unavailable host can still
show a static fallback. The owner listing does not send these settings in a
teammate-only share.

To check a candidate, connect an isolated desktop profile to Paired Web. Create
a fixture Squad, assign two local Bots, and apply a host default avatar pack.
Confirm Web shows the Squad and both members, and compare the avatar of a Bot
that has no pack assigned individually. Check that the fixture changes nothing
in a real profile and that a browser-local Squad still exists after refresh.
