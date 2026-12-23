import { getRouteApi } from "@tanstack/react-router";
import { TagsPage } from "../../features/tags";

const route = getRouteApi("/shell/tags");

export function TagsRoute() {
    const { tags = [], status = "all" } = route.useSearch();
    const navigate = route.useNavigate();
    return (
        <TagsPage
            chosen={tags}
            status={status}
            // Replacing the entry keeps back/forward for leaving the screen; what is not chosen stays out of the URL.
            onChange={(next) =>
                navigate({
                    search: {
                        tags: next.chosen.length > 0 ? next.chosen : undefined,
                        status: next.status === "all" ? undefined : next.status,
                    },
                    replace: true,
                })
            }
        />
    );
}
