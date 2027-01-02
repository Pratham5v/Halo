from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView

from accounts.api import (
    BetaEmailLoginView, BetaEmailRegisterView, DemoPhoneResetView, DemoPhoneSignInView, DeviceView, LogoutView, MeView,
)
from accounts.get_app import WaitlistView, public_get_page
from circles.api import (
    CircleDetailView, CircleView, InviteAcceptView, InviteDeclineView, InviteDetailView,
    InvitePreviewView, InviteView, MemberRemovalView, MembershipView, MessageOverviewView,
    MessageReactView, MessageThreadView, MessageTranscribeView, PendingInviteListView,
)
from circles.connect import (
    ConnectMeView, ConnectPreviewView, ConnectRequestAcceptView, ConnectRequestCreateView,
    ConnectRequestDeclineView, ConnectRequestListView, ConnectResetView, public_connect_page,
)
from followups.api import ContactAttemptView, FollowUpAcceptView, FollowUpRequestView
from journeys.api import (
    CloseJourneyView, JourneyLocationView, EtaView, JourneyDetailView, JourneyHistoryView, JourneyListView,
    SavedTripDetailView, SavedTripView, SaveRecentJourneyView,
)
from journeys.places import NearbyPlacesView, PlaceSearchView
from journeys.resolve_link import ResolveLinkView
from journeys.share_links import JourneyShareLinkView, PublicShareStatusView, public_share_page
from journeys.trips import TravelTripDetailView, TravelTripListCreateView, TravelTripUpdateView
from journeys.models import Journey
from journeys.reports import ReportView
from journeys.work_inbox import SendMessage, WorkInbox
from notifications.api import InboxView
from sos.work import WorkIncidentView
from sos.api import (
    EmergencyContactDetailView, EmergencyContactListView, SOSAlertListView,
    SOSIncidentDetailView, SOSIncidentListView, SOSIncidentLocationView, SOSIncidentResolveView,
    SOSIncidentRespondView,
)


def health(_request):
    return JsonResponse({"status": "ok"})


api = [
    path("work/inbox/", WorkInbox.as_view()),
    path("work/shifts/<uuid:shift_id>/messages/", SendMessage.as_view()),
    path("work/reports/", ReportView.as_view()),
    path("work/reports/<uuid:shift_id>/", ReportView.as_view()),
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("me/", MeView.as_view()),
    path("demo/phone-signin/", DemoPhoneSignInView.as_view()),
    path("demo/phone-reset/", DemoPhoneResetView.as_view()),
    path("auth/register/", BetaEmailRegisterView.as_view()),
    path("auth/login/", BetaEmailLoginView.as_view()),
    path("auth/logout/", LogoutView.as_view()),
    path("waitlist/", WaitlistView.as_view()),
    path("devices/<uuid:installation_id>/", DeviceView.as_view()),
    path("circles/", CircleView.as_view()),
    path("circles/<uuid:circle_id>/", CircleDetailView.as_view()),
    path("circles/<uuid:circle_id>/invites/", InviteView.as_view()),
    path("circles/<uuid:circle_id>/invites/<int:invite_id>/", InviteDetailView.as_view()),
    path("circles/<uuid:circle_id>/membership/", MembershipView.as_view()),
    path("circles/<uuid:circle_id>/members/<int:user_id>/", MemberRemovalView.as_view()),
    path("invites/pending/", PendingInviteListView.as_view()),
    path("invites/preview/", InvitePreviewView.as_view()),
    path("invites/accept/", InviteAcceptView.as_view()),
    path("invites/<int:invite_id>/decline/", InviteDeclineView.as_view()),
    path("connect/me/", ConnectMeView.as_view()),
    path("connect/me/reset/", ConnectResetView.as_view()),
    path("connect/preview/", ConnectPreviewView.as_view()),
    path("connect/request/", ConnectRequestCreateView.as_view()),
    path("connect/requests/", ConnectRequestListView.as_view()),
    path("connect/requests/<uuid:request_id>/accept/", ConnectRequestAcceptView.as_view()),
    path("connect/requests/<uuid:request_id>/decline/", ConnectRequestDeclineView.as_view()),
    path("messages/", MessageOverviewView.as_view()),
    path("messages/thread/", MessageThreadView.as_view()),
    path("messages/<int:message_id>/react/", MessageReactView.as_view()),
    path("messages/<int:message_id>/transcribe/", MessageTranscribeView.as_view()),
    path("saved-trips/", SavedTripView.as_view()),
    path("saved-trips/<uuid:pk>/", SavedTripDetailView.as_view()),
    path("trips/", TravelTripListCreateView.as_view()),
    path("trips/<uuid:trip_id>/", TravelTripDetailView.as_view()),
    path("trips/<uuid:trip_id>/update/", TravelTripUpdateView.as_view()),
    path("places/search/", PlaceSearchView.as_view()),
    path("places/nearby/", NearbyPlacesView.as_view()),
    path("places/resolve-link/", ResolveLinkView.as_view()),
    path("journeys/", JourneyListView.as_view()),
    path("journeys/history/", JourneyHistoryView.as_view()),
    path("journeys/<uuid:journey_id>/", JourneyDetailView.as_view()),
    path("journeys/<uuid:journey_id>/location/", JourneyLocationView.as_view()),
    path("journeys/<uuid:journey_id>/save/", SaveRecentJourneyView.as_view()),
    path("journeys/<uuid:journey_id>/share-link/", JourneyShareLinkView.as_view()),
    path("share/<str:token>/", PublicShareStatusView.as_view()),
    path("journeys/<uuid:journey_id>/eta/", EtaView.as_view()),
    path("journeys/<uuid:journey_id>/arrive/", CloseJourneyView.as_view(final_status=Journey.Status.ARRIVED), name="arrive"),
    path("journeys/<uuid:journey_id>/cancel/", CloseJourneyView.as_view(final_status=Journey.Status.CANCELLED), name="cancel"),
    path("journeys/<uuid:journey_id>/contact-attempts/", ContactAttemptView.as_view()),
    path("journeys/<uuid:journey_id>/follow-ups/", FollowUpRequestView.as_view()),
    path("follow-ups/<uuid:follow_up_id>/accept/", FollowUpAcceptView.as_view()),
    path("inbox/", InboxView.as_view()),
    path("emergency-contacts/", EmergencyContactListView.as_view()),
    path("emergency-contacts/<uuid:pk>/", EmergencyContactDetailView.as_view()),
    path("sos-incidents/", SOSIncidentListView.as_view()),
    path("sos-incidents/<uuid:pk>/", SOSIncidentDetailView.as_view()),
    path("sos-incidents/<uuid:pk>/resolve/", SOSIncidentResolveView.as_view()),
    path("sos-incidents/<uuid:pk>/location/", SOSIncidentLocationView.as_view()),
    path("sos-incidents/<uuid:pk>/respond/", SOSIncidentRespondView.as_view()),
    path("work/incidents/<uuid:pk>/", WorkIncidentView.as_view()),
    path("sos-alerts/", SOSAlertListView.as_view()),
]

urlpatterns = [
    path("health/", health),
    path("get/", public_get_page),
    path("t/<str:token>/", public_share_page),
    path("c/<str:token>/", public_connect_page),
    path("api/v1/", include(api)),
]
