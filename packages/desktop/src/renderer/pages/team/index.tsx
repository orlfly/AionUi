import { ipcBridge } from '@/common';
import { Spin } from '@arco-design/web-react';
import React from 'react';
import { Navigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { useKaneoTeams } from '@renderer/pages/teamDirectory/hooks/useKaneoTeams';
import TeamPage from './TeamPage';

const TeamIndex: React.FC = () => {
  const { id } = useParams<{ id: string }>();

  const { data: team, isLoading } = useSWR(id ? `team/${id}` : null, () => ipcBridge.team.get.invoke({ id: id! }));
  const { teams: kaneoTeams, isLoading: kaneoLoading } = useKaneoTeams();
  const kaneoTeam = kaneoTeams.find((entry) => entry.id === id);

  if (isLoading || kaneoLoading) return <Spin loading />;
  if (kaneoTeam && kaneoTeam.role !== 'owner') return <Navigate to={`/team-directory/${id}`} replace />;
  if (kaneoTeam && !team) return <Navigate to={`/team-directory/${id}`} replace />;
  if (!team) return <Navigate to='/team-directory' replace />;
  return <TeamPage key={team.id} team={team} />;
};

export default TeamIndex;
